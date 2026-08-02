package xray

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
)

type PanelType string

const (
	PanelXUI  PanelType = "x-ui"
	Panel3XUI PanelType = "3x-ui"
	PanelXray PanelType = "xray"
	Unknown   PanelType = "unknown"
)

type PortInfo struct {
	Port        int    `json:"port"`
	Protocol    string `json:"protocol"` // tcp/udp
	Process     string `json:"process"`  // xray | x-ui
	Connections int    `json:"connections"`
}

type XrayInfo struct {
	Panel        PanelType  `json:"panel"`
	Version      string     `json:"version"`
	XrayVer      string     `json:"xray_version"`
	Running      bool       `json:"running"`       // x-ui service
	XrayRunning  bool       `json:"xray_running"`  // xray process
	PanelPort    int        `json:"panel_port"`    // 3x-ui web port
	Ports        []PortInfo `json:"ports"`         // xray inbound ports
	TotalConns   int        `json:"total_connections"`
	XrayUptime   string     `json:"xray_uptime"`
	XrayMemoryMB float64    `json:"xray_memory_mb"`
}

var versionRe = regexp.MustCompile(`v?(\d+\.\d+\.\d+)`)

// extractVersion pulls a semver out of arbitrary CLI output (menus, banners…)
// so we never dump raw menu text into the UI.
func extractVersion(out string) string {
	m := versionRe.FindStringSubmatch(out)
	if len(m) > 1 {
		return "v" + m[1]
	}
	return ""
}

func run(ctx context.Context, name string, args ...string) string {
	out, err := exec.CommandContext(ctx, name, args...).Output()
	if err != nil {
		return ""
	}
	return string(out)
}

func runShell(ctx context.Context, script string) string {
	out, err := exec.CommandContext(ctx, "bash", "-c", script).Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

func Detect(ctx context.Context) *XrayInfo {
	info := &XrayInfo{Panel: Unknown}

	// ── Panel detection + version (regex only — never raw menu output) ──
	if _, err := os.Stat("/usr/local/x-ui/x-ui"); err == nil {
		// MHSanaei 3x-ui installs to /usr/local/x-ui
		info.Panel = Panel3XUI
		for _, probe := range []string{
			runShell(ctx, "/usr/local/x-ui/x-ui -v 2>/dev/null"),
			runShell(ctx, "x-ui settings 2>/dev/null | head -20"),
			runShell(ctx, "journalctl -u x-ui -n 200 --no-pager -o cat 2>/dev/null | grep -i -m1 'version\\|panel v'"),
		} {
			if v := extractVersion(probe); v != "" {
				info.Version = v
				break
			}
		}
	} else if out := run(ctx, "x-ui", "version"); out != "" {
		info.Panel = PanelXUI
		info.Version = extractVersion(out)
	}

	// ── Xray core version ──
	for _, probe := range []string{
		run(ctx, "xray", "version"),
		runShell(ctx, "/usr/local/x-ui/bin/xray-linux-$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/') version 2>/dev/null"),
		runShell(ctx, "ls /usr/local/x-ui/bin/xray-linux-* 2>/dev/null | head -1 | xargs -I{} {} version 2>/dev/null"),
	} {
		if probe == "" {
			continue
		}
		first := strings.SplitN(probe, "\n", 2)[0]
		if v := extractVersion(first); v != "" {
			info.XrayVer = v
			if info.Panel == Unknown {
				info.Panel = PanelXray
			}
			break
		}
	}

	// ── Service / process state ──
	info.Running = strings.TrimSpace(run(ctx, "systemctl", "is-active", "x-ui")) == "active"
	info.XrayRunning = runShell(ctx, "pgrep -x xray >/dev/null 2>&1 || pgrep -f 'xray-linux' >/dev/null 2>&1; echo $?") == "0"

	// ── 3x-ui panel port (from its own settings command) ──
	if info.Panel == Panel3XUI {
		if out := runShell(ctx, "/usr/local/x-ui/x-ui setting -show 2>/dev/null | grep -i port | head -1"); out != "" {
			if m := regexp.MustCompile(`(\d{2,5})`).FindString(out); m != "" {
				info.PanelPort, _ = strconv.Atoi(m)
			}
		}
	}

	// ── Listening ports of the xray process (the inbounds) ──
	info.Ports = listXrayPorts(ctx)

	// ── Connections per port + total ──
	conns := establishedByPort(ctx)
	total := 0
	for i := range info.Ports {
		c := conns[info.Ports[i].Port]
		info.Ports[i].Connections = c
		total += c
	}
	info.TotalConns = total

	// ── Xray process resources (binary can be named xray or xray-linux-<arch>) ──
	if out := runShell(ctx, "PID=$(pgrep -x xray 2>/dev/null | head -1); [ -z \"$PID\" ] && PID=$(pgrep -f 'xray-linux' 2>/dev/null | head -1); [ -n \"$PID\" ] && ps -o etime=,rss= -p $PID 2>/dev/null | head -1"); out != "" {
		fields := strings.Fields(out)
		if len(fields) >= 2 {
			info.XrayUptime = fields[0]
			if rssKB, err := strconv.ParseFloat(fields[1], 64); err == nil {
				info.XrayMemoryMB = rssKB / 1024
			}
		}
	}

	return info
}

// listXrayPorts parses `ss -tulnp` for sockets owned by the xray process.
func listXrayPorts(ctx context.Context) []PortInfo {
	out := runShell(ctx, "ss -tulnp 2>/dev/null | grep -E 'xray'")
	if out == "" {
		return nil
	}
	seen := map[string]bool{}
	var ports []PortInfo
	for _, line := range strings.Split(out, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 5 {
			continue
		}
		proto := fields[0] // tcp / udp
		local := fields[4] // e.g. *:443, 0.0.0.0:8443, [::]:2053
		idx := strings.LastIndex(local, ":")
		if idx < 0 {
			continue
		}
		port, err := strconv.Atoi(local[idx+1:])
		if err != nil {
			continue
		}
		key := proto + ":" + strconv.Itoa(port)
		if seen[key] {
			continue
		}
		seen[key] = true
		ports = append(ports, PortInfo{Port: port, Protocol: proto, Process: "xray"})
	}
	return ports
}

// establishedByPort counts ESTABLISHED TCP connections grouped by local port.
func establishedByPort(ctx context.Context) map[int]int {
	res := map[int]int{}
	out := runShell(ctx, "ss -tn state established 2>/dev/null | tail -n +2 | awk '{print $3}'")
	for _, line := range strings.Split(out, "\n") {
		idx := strings.LastIndex(line, ":")
		if idx < 0 {
			continue
		}
		if port, err := strconv.Atoi(line[idx+1:]); err == nil {
			res[port]++
		}
	}
	return res
}

// JSON helper used by the executor
func (i *XrayInfo) JSON() string {
	b, _ := json.MarshalIndent(i, "", "  ")
	return string(b)
}

func UpdateXray(ctx context.Context, panel PanelType) (string, error) {
	switch panel {
	case PanelXUI, Panel3XUI:
		out, err := exec.CommandContext(ctx, "bash", "-c", "x-ui update").CombinedOutput()
		return string(out), err
	case PanelXray:
		out, err := exec.CommandContext(ctx, "bash", "-c", `bash -c "$(curl -L https://github.com/XTLS/Xray-install/raw/main/install.sh)" @ update`).CombinedOutput()
		return string(out), err
	}
	return "No panel detected", nil
}
