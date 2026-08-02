package services

import (
	"context"
	"encoding/base64"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

type ServiceInfo struct {
	Name   string `json:"name"`
	Active bool   `json:"active"`
	Loaded bool   `json:"loaded"`
	Enable bool   `json:"enable"`
}

func List(ctx context.Context) ([]ServiceInfo, error) {
	// Enable state comes from unit-files (list-units' 4th column is sub-state, NOT enablement)
	enableMap := map[string]string{}
	if out, err := exec.CommandContext(ctx, "systemctl", "list-unit-files", "--type=service", "--no-pager", "--no-legend", "--plain").Output(); err == nil {
		for _, line := range strings.Split(string(out), "\n") {
			fields := strings.Fields(strings.TrimSpace(line))
			if len(fields) < 2 {
				continue
			}
			name := strings.TrimSuffix(fields[0], ".service")
			enableMap[name] = fields[1] // enabled | disabled | static | masked | ...
		}
	}

	// --plain strips the ● bullet that otherwise shifts fields on failed units
	cmd := exec.CommandContext(ctx, "systemctl", "list-units", "--type=service", "--all", "--no-pager", "--no-legend", "--plain")
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("list services: %w", err)
	}
	seen := map[string]bool{}
	var services []ServiceInfo
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 3 {
			continue
		}
		name := strings.TrimSuffix(fields[0], ".service")
		loaded := fields[1] == "loaded"
		active := fields[2] == "active"
		enable := enableMap[name] == "enabled"
		seen[name] = true
		services = append(services, ServiceInfo{Name: name, Active: active, Loaded: loaded, Enable: enable})
	}
	// Units installed but not loaded (e.g. disabled and never started this boot)
	// still must appear — searchable by name.
	for name, state := range enableMap {
		if seen[name] || strings.HasSuffix(name, "@") {
			continue
		}
		services = append(services, ServiceInfo{Name: name, Active: false, Loaded: false, Enable: state == "enabled"})
	}
	return services, nil
}

func Start(ctx context.Context, name string) (string, error) {
	out, err := exec.CommandContext(ctx, "systemctl", "start", name).CombinedOutput()
	return string(out), err
}

func Stop(ctx context.Context, name string) (string, error) {
	out, err := exec.CommandContext(ctx, "systemctl", "stop", name).CombinedOutput()
	return string(out), err
}

func Restart(ctx context.Context, name string) (string, error) {
	out, err := exec.CommandContext(ctx, "systemctl", "restart", name).CombinedOutput()
	return string(out), err
}

func Enable(ctx context.Context, name string) (string, error) {
	out, err := exec.CommandContext(ctx, "systemctl", "enable", name).CombinedOutput()
	return string(out), err
}

func Disable(ctx context.Context, name string) (string, error) {
	out, err := exec.CommandContext(ctx, "systemctl", "disable", name).CombinedOutput()
	return string(out), err
}

// WriteUnit writes a base64-encoded systemd unit file and runs daemon-reload.
// Only names with "vpsguard-" prefix are allowed to prevent overwriting system services.
func WriteUnit(ctx context.Context, name, b64Content string) (string, error) {
	if !strings.HasPrefix(name, "vpsguard-") {
		return "", fmt.Errorf("invalid unit name: must start with vpsguard-")
	}
	decoded, err := base64.StdEncoding.DecodeString(b64Content)
	if err != nil {
		return "", fmt.Errorf("decode base64: %w", err)
	}
	unitPath := filepath.Join("/etc/systemd/system", name+".service")
	if err := os.WriteFile(unitPath, decoded, 0644); err != nil {
		return "", fmt.Errorf("write unit: %w", err)
	}
	out, err := exec.CommandContext(ctx, "systemctl", "daemon-reload").CombinedOutput()
	return string(out), err
}

func RemoveUnit(ctx context.Context, name string) (string, error) {
	if !strings.HasPrefix(name, "vpsguard-") {
		return "", fmt.Errorf("invalid unit name: must start with vpsguard-")
	}
	stop, _ := exec.CommandContext(ctx, "systemctl", "stop", name).CombinedOutput()
	disable, _ := exec.CommandContext(ctx, "systemctl", "disable", name).CombinedOutput()
	unitPath := filepath.Join("/etc/systemd/system", name+".service")
	os.Remove(unitPath)
	reload, err := exec.CommandContext(ctx, "systemctl", "daemon-reload").CombinedOutput()
	out := strings.TrimSpace(string(stop) + "\n" + string(disable) + "\n" + string(reload))
	return out, err
}
