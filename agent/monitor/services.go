package monitor

import (
	"context"
	"os/exec"
	"strings"
	"sync"
)

type ServicesMonitor struct {
	mu       sync.RWMutex
	services []string
}

func NewServicesMonitor(services []string) *ServicesMonitor {
	return &ServicesMonitor{services: services}
}

// SetServices replaces the monitored list at runtime (pushed from the panel's watch list).
func (m *ServicesMonitor) SetServices(services []string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.services = services
}

func (m *ServicesMonitor) Services() []string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]string, len(m.services))
	copy(out, m.services)
	return out
}

type ServiceStatus struct {
	Name   string `json:"name"`
	Active bool   `json:"active"`
}

// Common unit-name aliases across distros (Ubuntu uses ssh.service, RHEL sshd.service, etc.)
var serviceAliases = map[string][]string{
	"sshd":    {"ssh"},
	"ssh":     {"sshd"},
	"apache2": {"httpd"},
	"httpd":   {"apache2"},
	"mysql":   {"mariadb"},
	"mariadb": {"mysql"},
}

func (m *ServicesMonitor) Check(ctx context.Context) []ServiceStatus {
	services := m.Services()
	if len(services) == 0 {
		return nil
	}

	results := make([]ServiceStatus, 0, len(services))
	for _, svc := range services {
		active := checkService(ctx, svc)
		if !active {
			for _, alias := range serviceAliases[svc] {
				if checkService(ctx, alias) {
					active = true
					break
				}
			}
		}
		results = append(results, ServiceStatus{Name: svc, Active: active})
	}
	return results
}

func checkService(ctx context.Context, name string) bool {
	cmd := exec.CommandContext(ctx, "systemctl", "is-active", name)
	output, err := cmd.Output()
	if err != nil {
		return false
	}
	return strings.TrimSpace(string(output)) == "active"
}
