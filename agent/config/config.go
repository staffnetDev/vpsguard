package config

import (
	"fmt"
	"os"

	"gopkg.in/yaml.v3"
)

type Config struct {
	PanelURL          string   `yaml:"panel_url"`
	Token             string   `yaml:"token"`
	AgentID           string   `yaml:"agent_id"`
	HeartbeatInterval int      `yaml:"heartbeat_interval"`
	Services          []string `yaml:"services"`
	LogDir            string   `yaml:"log_dir"`
}

func Load(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config: %w", err)
	}

	var cfg Config
	if err := yaml.Unmarshal(data, &cfg); err != nil {
		return nil, fmt.Errorf("parse config: %w", err)
	}

	if cfg.PanelURL == "" {
		return nil, fmt.Errorf("panel_url is required")
	}
	if cfg.Token == "" {
		return nil, fmt.Errorf("token is required")
	}
	if cfg.AgentID == "" {
		return nil, fmt.Errorf("agent_id is required")
	}
	if cfg.HeartbeatInterval <= 0 {
		cfg.HeartbeatInterval = 15
	}
	if cfg.LogDir == "" {
		cfg.LogDir = "/var/log/vpsguard"
	}
	if cfg.Services == nil {
		cfg.Services = []string{"x-ui", "sshd"}
	}

	return &cfg, nil
}
