package firewall

import (
	"context"
	"fmt"
	"os/exec"
	"strings"
)

type Rule struct {
	Protocol string `json:"protocol"`
	Port     string `json:"port"`
	Action   string `json:"action"`
	From     string `json:"from,omitempty"`
	Chain    string `json:"chain,omitempty"`
	Table    string `json:"table,omitempty"`
}

type Status struct {
	Active bool   `json:"active"`
	Uses   string `json:"uses"`
	Rules  []Rule `json:"rules"`
	Table  string `json:"table"`
}

var defaultChains = map[string]string{
	"filter": "INPUT",
	"nat":    "PREROUTING",
	"mangle": "PREROUTING",
	"raw":    "PREROUTING",
}

var tableChains = map[string][]string{
	"filter": {"INPUT", "FORWARD", "OUTPUT"},
	"nat":    {"PREROUTING", "INPUT", "OUTPUT", "POSTROUTING"},
	"mangle": {"PREROUTING", "INPUT", "FORWARD", "OUTPUT", "POSTROUTING"},
	"raw":    {"PREROUTING", "OUTPUT"},
}

func GetStatus(ctx context.Context, table string) *Status {
	status := &Status{Active: true, Table: table}

	if table == "" {
		table = "filter"
	}

	if out, err := exec.CommandContext(ctx, "ufw", "status", "numbered").Output(); err == nil && table == "filter" {
		status.Uses = "ufw"
		status.Active = strings.Contains(string(out), "Status: active")
		for _, line := range strings.Split(string(out), "\n") {
			line = strings.TrimSpace(line)
			if strings.Contains(line, "ALLOW") || strings.Contains(line, "DENY") {
				parts := strings.Fields(line)
				if len(parts) >= 3 {
					r := Rule{}
					for _, p := range parts {
						if strings.Contains(p, "/") {
							portProto := strings.Split(p, "/")
							r.Port = portProto[0]
							if len(portProto) > 1 {
								r.Protocol = portProto[1]
							}
						}
						if p == "ALLOW" || p == "ALLOWIN" || p == "ALLOWOUT" {
							r.Action = "ALLOW"
						} else if p == "DENY" || p == "DENYIN" || p == "DENYOUT" {
							r.Action = "DENY"
						}
						if strings.HasPrefix(p, "Anywhere") || strings.Contains(p, ".") {
							r.From = p
						}
					}
					if r.Action != "" {
						status.Rules = append(status.Rules, r)
					}
				}
			}
		}
		return status
	}

	status.Uses = "iptables"
	saveOut, err := exec.CommandContext(ctx, "iptables-save", "-t", table).Output()
	if err != nil {
		saveOut, _ = exec.CommandContext(ctx, "iptables-save").Output()
	}
	for _, line := range strings.Split(string(saveOut), "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "-A ") {
			continue
		}
		parts := strings.Fields(line)
		if len(parts) < 4 {
			continue
		}
		chain := parts[1]
		valid := false
		for _, c := range tableChains[table] {
			if c == chain {
				valid = true
				break
			}
		}
		if !valid {
			continue
		}
		proto := ""
		port := ""
		from := ""
		action := parts[len(parts)-1]
		for i, p := range parts {
			if p == "-p" && i+1 < len(parts) {
				proto = parts[i+1]
			}
			if p == "--dport" && i+1 < len(parts) {
				port = parts[i+1]
			}
			if p == "-s" && i+1 < len(parts) {
				from = parts[i+1]
			}
		}
		if action == "ACCEPT" || action == "DROP" || action == "REJECT" || action == "DNAT" || action == "SNAT" || action == "MASQUERADE" || action == "LOG" || action == "MARK" || action == "NOTRACK" {
			status.Rules = append(status.Rules, Rule{
				Action:   action,
				Protocol: proto,
				Port:     port,
				From:     from,
				Chain:    chain,
				Table:    table,
			})
		}
	}
	return status
}

func AddRule(ctx context.Context, port, protocol, table, chain, from string, extra []string) (string, error) {
	if table == "" {
		table = "filter"
	}
	if chain == "" {
		chain = defaultChains[table]
	}

	proto := "tcp"
	if protocol == "udp" {
		proto = "udp"
	}

	if table == "filter" && port != "" {
		actionFlag := "allow"
		if len(extra) > 0 && extra[0] == "DROP" {
			actionFlag = "deny"
		}
		if out, err := exec.CommandContext(ctx, "ufw", actionFlag, fmt.Sprintf("%s/%s", port, protocol)).CombinedOutput(); err == nil {
			return string(out), nil
		}
	}

	args := []string{"-t", table, "-A", chain, "-p", proto}
	if from != "" {
		args = append(args, "-s", from)
	}
	if port != "" {
		args = append(args, "--dport", port)
	}

	if table == "nat" {
		if len(extra) > 0 && extra[0] == "to_dest" && len(extra) > 1 {
			args = append(args, "-j", "DNAT", "--to-destination", extra[1])
		} else if len(extra) > 0 && extra[0] == "to_src" && len(extra) > 1 {
			args = append(args, "-j", "SNAT", "--to-source", extra[1])
		} else {
			args = append(args, "-j", "DNAT")
		}
	} else if table == "mangle" && len(extra) > 0 {
		switch {
		case strings.HasPrefix(extra[0], "mark"):
			val := strings.TrimPrefix(extra[0], "mark")
			args = append(args, "-j", "MARK", "--set-mark", val)
		case strings.HasPrefix(extra[0], "tos"):
			val := strings.TrimPrefix(extra[0], "tos")
			args = append(args, "-j", "TOS", "--set-tos", val)
		case strings.HasPrefix(extra[0], "ttl"):
			val := strings.TrimPrefix(extra[0], "ttl")
			args = append(args, "-j", "TTL", "--ttl-set", val)
		default:
			args = append(args, "-j", "MARK", "--set-mark", "1")
		}
	} else if table == "raw" {
		args = append(args, "-j", "NOTRACK")
	} else {
		iptAction := "ACCEPT"
		if len(extra) > 0 && extra[0] == "DROP" {
			iptAction = "DROP"
		}
		if len(extra) > 0 && extra[0] == "REJECT" {
			iptAction = "REJECT"
		}
		args = append(args, "-j", iptAction)
	}

	out, err := exec.CommandContext(ctx, "iptables", args...).CombinedOutput()
	return string(out), err
}

func RemoveRule(ctx context.Context, port, protocol, table, chain string) (string, error) {
	if table == "" {
		table = "filter"
	}
	if chain == "" {
		chain = defaultChains[table]
	}

	if table == "filter" {
		if out, err := exec.CommandContext(ctx, "ufw", "delete", "allow", fmt.Sprintf("%s/%s", port, protocol)).CombinedOutput(); err == nil {
			return string(out), nil
		}
		if out, err := exec.CommandContext(ctx, "ufw", "delete", "deny", fmt.Sprintf("%s/%s", port, protocol)).CombinedOutput(); err == nil {
			return string(out), nil
		}
	}

	out, err := exec.CommandContext(ctx, "iptables", "-t", table, "-L", chain, "--line-numbers", "-n").Output()
	if err != nil {
		return "", err
	}
	protoUpper := strings.ToUpper(protocol)
	for _, line := range strings.Split(string(out), "\n") {
		lower := strings.ToLower(line)
		if port != "" && !strings.Contains(lower, "dpt:"+port) {
			continue
		}
		if protocol != "" && !strings.Contains(strings.ToUpper(line), protoUpper) {
			continue
		}
		if port == "" && protocol == "" {
			continue
		}
		parts := strings.Fields(line)
		if len(parts) > 0 {
			delOut, delErr := exec.CommandContext(ctx, "iptables", "-t", table, "-D", chain, parts[0]).CombinedOutput()
			return string(delOut), delErr
		}
	}
	return "", fmt.Errorf("no rule found for %s/%s in table %s chain %s", port, protocol, table, chain)
}
