package updater

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"

	"vpsguard-agent/version"
)

// baseHTTPURL derives the HTTP base URL from panel_url regardless of whether
// the config stores the ws endpoint ("http://host/ws/agent") or the base URL ("http://host").
func baseHTTPURL(panelURL string) string {
	u := panelURL
	// Strip WebSocket-specific path suffixes
	u = strings.TrimSuffix(u, "/ws/agent")
	u = strings.TrimSuffix(u, "/ws")
	u = strings.TrimRight(u, "/")
	// Convert ws→http schemes
	if strings.HasPrefix(u, "ws://") {
		return "http://" + u[5:]
	}
	if strings.HasPrefix(u, "wss://") {
		return "https://" + u[6:]
	}
	return u
}

type UpdateCheck struct {
	UpdateAvailable bool   `json:"update_available"`
	CurrentVersion  string `json:"current_version"`
	LatestVersion   string `json:"latest_version"`
	DownloadURL     string `json:"download_url"`
}

func Check(panelURL string) (*UpdateCheck, error) {
	arch := runtime.GOARCH
	base := baseHTTPURL(panelURL)
	url := fmt.Sprintf("%s/api/agents/update-check?version=%s&arch=%s", base, version.Version, arch)

	resp, err := http.Get(url)
	if err != nil {
		return nil, fmt.Errorf("check update: %w", err)
	}
	defer resp.Body.Close()

	var result UpdateCheck
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, fmt.Errorf("decode response: %w", err)
	}
	return &result, nil
}

func Apply(panelURL, downloadURL string) error {
	arch := runtime.GOARCH
	base := baseHTTPURL(panelURL)
	url := fmt.Sprintf("%s%s&arch=%s", base, downloadURL, arch)

	slog.Info("downloading update", "url", url)
	resp, err := http.Get(url)
	if err != nil {
		return fmt.Errorf("download: %w", err)
	}
	defer resp.Body.Close()

	tmpPath := "/tmp/vpsguard-agent-update"
	f, err := os.Create(tmpPath)
	if err != nil {
		return fmt.Errorf("create tmp: %w", err)
	}
	if _, err := io.Copy(f, resp.Body); err != nil {
		f.Close()
		return fmt.Errorf("write: %w", err)
	}
	f.Close()

	if err := os.Chmod(tmpPath, 0755); err != nil {
		return fmt.Errorf("chmod: %w", err)
	}

	if err := os.Rename(tmpPath, "/usr/local/bin/vpsguard-agent"); err != nil {
		return fmt.Errorf("rename: %w", err)
	}

	slog.Info("update applied, restarting...")
	cmd := exec.Command("systemctl", "restart", "vpsguard-agent")
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("restart: %w", err)
	}
	return nil
}

func StartAutoUpdate(panelURL string) {
	ticker := time.NewTicker(30 * time.Minute)
	defer ticker.Stop()

	for range ticker.C {
		slog.Debug("checking for updates")
		check, err := Check(panelURL)
		if err != nil {
			slog.Warn("update check failed", "error", err)
			continue
		}
		if check.UpdateAvailable {
			slog.Info("update available", "from", check.CurrentVersion, "to", check.LatestVersion)
			if err := Apply(panelURL, check.DownloadURL); err != nil {
				slog.Error("update failed", "error", err)
			}
			return
		}
	}
}
