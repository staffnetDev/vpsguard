package executor

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"

	"vpsguard-agent/firewall"
	"vpsguard-agent/services"
	"vpsguard-agent/version"
	"vpsguard-agent/xray"
)

type Result struct {
	Output   string `json:"output"`
	ExitCode int    `json:"exit_code"`
}

type Executor struct{}

func New() *Executor {
	return &Executor{}
}

func (e *Executor) Execute(ctx context.Context, command string) (*Result, error) {
	switch {
	case strings.HasPrefix(command, "xray:status"):
		info := xray.Detect(ctx)
		data, _ := json.MarshalIndent(info, "", "  ")
		return &Result{Output: string(data), ExitCode: 0}, nil

	case strings.HasPrefix(command, "xray:connections"):
		count, err := xray.GetActiveConnections(ctx)
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v", err), ExitCode: 1}, nil
		}
		return &Result{Output: fmt.Sprintf(`{"active_connections": %d}`, count), ExitCode: 0}, nil

	case strings.HasPrefix(command, "xray:logs"):
		lines := 100
		rest := strings.TrimSpace(strings.TrimPrefix(command, "xray:logs"))
		var logs []string
		var err error
		if rest == "error" {
			logs, err = xray.StreamErrorLogs(ctx, lines)
		} else {
			logs, err = xray.StreamAccessLogs(ctx, lines)
		}
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v", err), ExitCode: 1}, nil
		}
		return &Result{Output: strings.Join(logs, "\n"), ExitCode: 0}, nil

	case strings.HasPrefix(command, "xray:update"):
		info := xray.Detect(ctx)
		output, err := xray.UpdateXray(ctx, info.Panel)
		if err != nil {
			return &Result{Output: fmt.Sprintf("Update error: %v\n%s", err, output), ExitCode: 1}, nil
		}
		return &Result{Output: output, ExitCode: 0}, nil

	case strings.HasPrefix(command, "xray:info"):
		info := xray.Detect(ctx)
		data, _ := json.MarshalIndent(info, "", "  ")
		return &Result{Output: string(data), ExitCode: 0}, nil

	case strings.HasPrefix(command, "firewall:status"):
		rest := strings.TrimSpace(strings.TrimPrefix(command, "firewall:status"))
		table := "filter"
		if rest != "" {
			table = rest
		}
		status := firewall.GetStatus(ctx, table)
		data, _ := json.MarshalIndent(status, "", "  ")
		return &Result{Output: string(data), ExitCode: 0}, nil

	case strings.HasPrefix(command, "firewall:add"):
			rest := strings.TrimSpace(strings.TrimPrefix(command, "firewall:add"))
			parts := strings.Fields(rest)
			if len(parts) < 3 {
				return &Result{Output: "Usage: firewall:add <table> [chain] <proto> [port] [from] [opts...]", ExitCode: 1}, nil
			}
			table := parts[0]
			idx := 1
			chain := ""
			for idx < len(parts) && !isProtocol(parts[idx]) {
				chain = parts[idx]
				idx++
			}
			proto := "tcp"
			if idx < len(parts) && isProtocol(parts[idx]) {
				proto = parts[idx]
				idx++
			}
			port := ""
			if idx < len(parts) && !strings.HasPrefix(parts[idx], "to_") && !strings.HasPrefix(parts[idx], "mark") && !strings.HasPrefix(parts[idx], "tos") && !strings.HasPrefix(parts[idx], "ttl") && parts[idx] != "NOTRACK" && parts[idx] != "ACCEPT" && parts[idx] != "DROP" && parts[idx] != "REJECT" && parts[idx] != "DNAT" && parts[idx] != "SNAT" && parts[idx] != "MASQUERADE" {
				port = parts[idx]
				idx++
			}
			from := ""
			if idx < len(parts) && !strings.HasPrefix(parts[idx], "to_") && !strings.HasPrefix(parts[idx], "mark") && !strings.HasPrefix(parts[idx], "tos") && !strings.HasPrefix(parts[idx], "ttl") && parts[idx] != "NOTRACK" && parts[idx] != "ACCEPT" && parts[idx] != "DROP" && parts[idx] != "REJECT" && parts[idx] != "DNAT" && parts[idx] != "SNAT" && parts[idx] != "MASQUERADE" {
				from = parts[idx]
				idx++
			}
			var extra []string
			if idx < len(parts) {
				extra = parts[idx:]
			}
			out, err := firewall.AddRule(ctx, port, proto, table, chain, from, extra)
			if err != nil {
				return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
			}
			return &Result{Output: fmt.Sprintf("Rule added to %s/%s\n%s", table, chain, out), ExitCode: 0}, nil

		case strings.HasPrefix(command, "firewall:remove"):
			rest := strings.TrimSpace(strings.TrimPrefix(command, "firewall:remove"))
			parts := strings.Fields(rest)
			if len(parts) < 3 {
				return &Result{Output: "Usage: firewall:remove <table> [chain] <proto> [port]", ExitCode: 1}, nil
			}
			table := parts[0]
			idx := 1
			chain := ""
			for idx < len(parts) && !isProtocol(parts[idx]) {
				chain = parts[idx]
				idx++
			}
			proto := "tcp"
			if idx < len(parts) && isProtocol(parts[idx]) {
				proto = parts[idx]
				idx++
			}
			port := ""
			if idx < len(parts) {
				port = parts[idx]
			}
			out, err := firewall.RemoveRule(ctx, port, proto, table, chain)
			if err != nil {
				return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
			}
			return &Result{Output: fmt.Sprintf("Removed from %s/%s\n%s", table, chain, out), ExitCode: 0}, nil

	case strings.HasPrefix(command, "service:list"):
		svcs, err := services.List(ctx)
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v", err), ExitCode: 1}, nil
		}
		data, _ := json.MarshalIndent(svcs, "", "  ")
		return &Result{Output: string(data), ExitCode: 0}, nil

	case strings.HasPrefix(command, "service:start"):
		parts := strings.Fields(strings.TrimPrefix(command, "service:start "))
		if len(parts) < 1 {
			return &Result{Output: "Usage: service:start <name>", ExitCode: 1}, nil
		}
		out, err := services.Start(ctx, parts[0])
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
		}
		return &Result{Output: out, ExitCode: 0}, nil

	case strings.HasPrefix(command, "service:stop"):
		parts := strings.Fields(strings.TrimPrefix(command, "service:stop "))
		if len(parts) < 1 {
			return &Result{Output: "Usage: service:stop <name>", ExitCode: 1}, nil
		}
		out, err := services.Stop(ctx, parts[0])
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
		}
		return &Result{Output: out, ExitCode: 0}, nil

	case strings.HasPrefix(command, "service:restart"):
		parts := strings.Fields(strings.TrimPrefix(command, "service:restart "))
		if len(parts) < 1 {
			return &Result{Output: "Usage: service:restart <name>", ExitCode: 1}, nil
		}
		out, err := services.Restart(ctx, parts[0])
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
		}
		return &Result{Output: out, ExitCode: 0}, nil

	case strings.HasPrefix(command, "service:enable"):
		parts := strings.Fields(strings.TrimPrefix(command, "service:enable "))
		if len(parts) < 1 {
			return &Result{Output: "Usage: service:enable <name>", ExitCode: 1}, nil
		}
		out, err := services.Enable(ctx, parts[0])
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
		}
		return &Result{Output: out, ExitCode: 0}, nil

	case strings.HasPrefix(command, "service:disable"):
		parts := strings.Fields(strings.TrimPrefix(command, "service:disable "))
		if len(parts) < 1 {
			return &Result{Output: "Usage: service:disable <name>", ExitCode: 1}, nil
		}
		out, err := services.Disable(ctx, parts[0])
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
		}
		return &Result{Output: out, ExitCode: 0}, nil

	case strings.HasPrefix(command, "service:write-unit "):
		rest := strings.TrimPrefix(command, "service:write-unit ")
		parts := strings.Fields(rest)
		if len(parts) < 2 {
			return &Result{Output: "Usage: service:write-unit <name> <base64_content>", ExitCode: 1}, nil
		}
		if !strings.HasPrefix(parts[0], "vpsguard-") {
			return &Result{Output: "Error: unit name must start with vpsguard-", ExitCode: 1}, nil
		}
		out, err := services.WriteUnit(ctx, parts[0], parts[1])
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
		}
		return &Result{Output: out, ExitCode: 0}, nil

	case strings.HasPrefix(command, "service:rm-unit "):
		parts := strings.Fields(strings.TrimPrefix(command, "service:rm-unit "))
		if len(parts) < 1 {
			return &Result{Output: "Usage: service:rm-unit <name>", ExitCode: 1}, nil
		}
		if !strings.HasPrefix(parts[0], "vpsguard-") {
			return &Result{Output: "Error: unit name must start with vpsguard-", ExitCode: 1}, nil
		}
		out, err := services.RemoveUnit(ctx, parts[0])
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v\n%s", err, out), ExitCode: 1}, nil
		}
		return &Result{Output: out, ExitCode: 0}, nil

	case strings.HasPrefix(command, "agent:version"):
		return &Result{Output: version.Version, ExitCode: 0}, nil

	case strings.HasPrefix(command, "agent:update"):
		parts := strings.Fields(strings.TrimPrefix(command, "agent:update "))
		if len(parts) < 1 {
			return &Result{Output: "Usage: agent:update <panel_url> (e.g. https://panel.example.com)", ExitCode: 1}, nil
		}
		panelURL := strings.TrimRight(parts[0], "/")
		if !strings.HasPrefix(panelURL, "http://") && !strings.HasPrefix(panelURL, "https://") {
			return &Result{Output: "Error: invalid panel URL — must start with http:// or https://", ExitCode: 1}, nil
		}
		selfPath, err := os.Executable()
		if err != nil {
			return &Result{Output: fmt.Sprintf("Error: %v", err), ExitCode: 1}, nil
		}
		bakPath := selfPath + ".bak"
		tmpPath := "/tmp/vpsguard-agent.new"

		cmds := []string{
			fmt.Sprintf("curl -fsSL --connect-timeout 10 '%s/api/agents/download' -o '%s'", panelURL, tmpPath),
			fmt.Sprintf("chmod +x '%s'", tmpPath),
			fmt.Sprintf("cp '%s' '%s'", selfPath, bakPath),
			fmt.Sprintf("mv '%s' '%s'", tmpPath, selfPath),
			"systemctl restart vpsguard-agent",
		}
		script := strings.Join(cmds, " && ")
		out, err := exec.CommandContext(ctx, "bash", "-c", script).CombinedOutput()
		if err != nil {
			return &Result{Output: fmt.Sprintf("Update failed: %v\n%s", err, string(out)), ExitCode: 1}, nil
		}
		return &Result{Output: "Agent updated and restarting...", ExitCode: 0}, nil

	case strings.HasPrefix(command, "agent:uninstall"):
		script := `systemctl stop vpsguard-agent 2>/dev/null
systemctl disable vpsguard-agent 2>/dev/null
rm -f /etc/systemd/system/vpsguard-agent.service
rm -f /usr/local/bin/vpsguard-agent
rm -rf /etc/vpsguard
systemctl daemon-reload`
		exec.CommandContext(ctx, "bash", "-c", script).CombinedOutput()
		return &Result{Output: "Agent uninstalled (service stopped, binary and config removed)", ExitCode: 0}, nil

	case strings.HasPrefix(command, "exec:"):
		return e.execShell(ctx, strings.TrimPrefix(command, "exec:"))

	default:
		return e.execShell(ctx, command)
	}
}

func isProtocol(s string) bool {
	return s == "tcp" || s == "udp" || s == "icmp" || s == "sctp"
}

// Max output returned to the panel (protects the WS message pipeline)
const maxOutputBytes = 256 * 1024

// Shell commands get a generous timeout — installers (e.g. 3x-ui) can take minutes
const shellTimeout = 15 * time.Minute

func (e *Executor) execShell(ctx context.Context, command string) (*Result, error) {
	ctx, cancel := context.WithTimeout(ctx, shellTimeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, "bash", "-c", command)
	out, err := cmd.CombinedOutput()

	output := string(out)
	if len(output) > maxOutputBytes {
		output = output[:maxOutputBytes] + fmt.Sprintf("\n\n[... output truncated at %d KB ...]", maxOutputBytes/1024)
	}

	// Timeout: the process was killed — report it honestly, never as success
	if ctx.Err() == context.DeadlineExceeded {
		output += fmt.Sprintf("\n\n[TIMEOUT] Command killed after %s. It did NOT finish.", shellTimeout)
		return &Result{Output: output, ExitCode: 124}, nil
	}

	exitCode := 0
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		} else {
			// Killed by signal, exec failure, etc. — never report success
			output += fmt.Sprintf("\n\n[ERROR] %v", err)
			exitCode = -1
		}
	}
	return &Result{Output: output, ExitCode: exitCode}, nil
}
