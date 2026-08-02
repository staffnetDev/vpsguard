package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"vpsguard-agent/config"
	"vpsguard-agent/executor"
	"vpsguard-agent/heartbeat"
	"vpsguard-agent/firewall"
	"vpsguard-agent/monitor"
	"vpsguard-agent/updater"
	"vpsguard-agent/xray"
	"vpsguard-agent/ws"
)

func main() {
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})))

	configPath := "/etc/vpsguard/agent.yml"
	if len(os.Args) > 1 {
		configPath = os.Args[1]
	}

	cfg, err := config.Load(configPath)
	if err != nil {
		slog.Error("failed to load config", "error", err)
		os.Exit(1)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	collector := heartbeat.NewCollector()
	exec := executor.New()
	svcMonitor := monitor.NewServicesMonitor(cfg.Services)

	var client *ws.Client
	client = ws.NewClient(cfg.PanelURL, cfg.Token, cfg.AgentID, func(commandID, command string) {
		slog.Info("executing command", "command_id", commandID, "command", command)

		// agent:watch svc1,svc2,... — panel pushes its watch list; heartbeat monitors it
		if strings.HasPrefix(command, "agent:watch ") {
			raw := strings.TrimSpace(strings.TrimPrefix(command, "agent:watch "))
			var list []string
			for _, s := range strings.Split(raw, ",") {
				if s = strings.TrimSpace(s); s != "" {
					list = append(list, s)
				}
			}
			if len(list) > 0 {
				svcMonitor.SetServices(list)
			}
			client.Send(ws.Message{
				Type:      "command_result",
				AgentID:   cfg.AgentID,
				CommandID: commandID,
				Output:    "watch list updated: " + strings.Join(list, ", "),
				ExitCode:  0,
			})
			return
		}

		go func() {
			result, err := exec.Execute(ctx, command)
			if err != nil {
				slog.Error("command failed", "command_id", commandID, "error", err)
				client.Send(ws.Message{
					Type:      "command_result",
					AgentID:   cfg.AgentID,
					CommandID: commandID,
					Output:    err.Error(),
					ExitCode:  -1,
				})
				return
			}
			client.Send(ws.Message{
				Type:      "command_result",
				AgentID:   cfg.AgentID,
				CommandID: commandID,
				Output:    result.Output,
				ExitCode:  result.ExitCode,
			})
		}()
	})

	// Retry initial connect with backoff
	for retry := 0; retry < 10; retry++ {
		if err := client.Connect(ctx); err != nil {
			slog.Warn("failed to connect, retrying", "attempt", retry+1, "error", err)
			time.Sleep(time.Duration(2<<retry) * 100 * time.Millisecond) // ~200ms, 400ms, 800ms, ... up to ~25s
			continue
		}
		break
	}

	interval := time.Duration(cfg.HeartbeatInterval) * time.Second
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	tickerXray := time.NewTicker(5 * time.Minute)
	defer tickerXray.Stop()

	tickerFirewall := time.NewTicker(30 * time.Second)
	defer tickerFirewall.Stop()

	time.Sleep(1 * time.Second)
	slog.Info("agent started", "agent_id", cfg.AgentID, "interval", interval)

	go updater.StartAutoUpdate(cfg.PanelURL)

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	for {
		select {
		case <-tickerXray.C:
			xrayInfo := xray.Detect(ctx)
			xrayJSON, _ := json.Marshal(xrayInfo)
			client.Send(ws.Message{
				Type:    "xray_status",
				AgentID: cfg.AgentID,
				Metrics: xrayJSON,
			})

		case <-tickerFirewall.C:
			fwStatus := firewall.GetStatus(ctx, "filter")
			fwJSON, _ := json.Marshal(fwStatus)
			client.Send(ws.Message{
				Type:    "firewall_status",
				AgentID: cfg.AgentID,
				Metrics: fwJSON,
			})

		case <-ticker.C:
			metrics, err := collector.Collect()
			if err != nil {
				slog.Error("collect metrics", "error", err)
				continue
			}
			serviceStatus := svcMonitor.Check(ctx)
			svcJSON, _ := json.Marshal(serviceStatus)
			metricsJSON, _ := json.Marshal(metrics)
			client.Send(ws.Message{
				Type:     "heartbeat",
				AgentID:  cfg.AgentID,
				Metrics:  metricsJSON,
				Services: svcJSON,
			})

		case <-sigCh:
			slog.Info("shutting down")
			client.Close()
			cancel()
			return
		}
	}
}
