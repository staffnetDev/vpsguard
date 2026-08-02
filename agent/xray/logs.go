package xray

import (
	"context"
	"fmt"
	"os/exec"
	"strings"
)

// Common access-log locations (3x-ui default, standalone xray)
var accessLogPaths = []string{
	"/usr/local/x-ui/access.log",
	"/usr/local/x-ui/bin/access.log",
	"/var/log/xray/access.log",
}

var errorLogPaths = []string{
	"/usr/local/x-ui/error.log",
	"/usr/local/x-ui/bin/error.log",
	"/var/log/xray/error.log",
	"/usr/local/x-ui/bin/log/error.log",
}

func tailFirst(ctx context.Context, paths []string, lines int) []string {
	for _, p := range paths {
		cmd := exec.CommandContext(ctx, "tail", "-n", fmt.Sprintf("%d", lines), p)
		if out, err := cmd.Output(); err == nil && strings.TrimSpace(string(out)) != "" {
			return strings.Split(strings.TrimSpace(string(out)), "\n")
		}
	}
	return nil
}

// StreamAccessLogs: xray access log if it exists, otherwise x-ui journal.
func StreamAccessLogs(ctx context.Context, lines int) ([]string, error) {
	if logs := tailFirst(ctx, accessLogPaths, lines); logs != nil {
		return logs, nil
	}
	cmd := exec.CommandContext(ctx, "journalctl", "-u", "x-ui", "--no-pager", "-n", fmt.Sprintf("%d", lines), "-o", "short-iso")
	out, err := cmd.Output()
	if err != nil {
		return nil, err
	}
	return strings.Split(strings.TrimSpace(string(out)), "\n"), nil
}

func StreamErrorLogs(ctx context.Context, lines int) ([]string, error) {
	if logs := tailFirst(ctx, errorLogPaths, lines); logs != nil {
		return logs, nil
	}
	cmd := exec.CommandContext(ctx, "journalctl", "-u", "x-ui", "--no-pager", "-n", fmt.Sprintf("%d", lines), "-p", "err", "-o", "short-iso")
	out, err := cmd.Output()
	if err != nil {
		return nil, err
	}
	return strings.Split(strings.TrimSpace(string(out)), "\n"), nil
}

func GetActiveConnections(ctx context.Context) (int, error) {
	cmd := exec.CommandContext(ctx, "bash", "-c", "ss -tnp state established 2>/dev/null | grep -c xray || echo 0")
	out, err := cmd.Output()
	if err != nil {
		return 0, err
	}
	var count int
	fmt.Sscanf(strings.TrimSpace(string(out)), "%d", &count)
	return count, nil
}
