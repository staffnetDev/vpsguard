package executor

import (
	"context"
	"testing"
)

func TestExecuteEcho(t *testing.T) {
	e := New()
	result, err := e.Execute(context.Background(), "echo hello world")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.ExitCode != 0 {
		t.Fatalf("expected exit code 0, got %d", result.ExitCode)
	}
	if result.Output != "hello world\n" {
		t.Fatalf("expected 'hello world\\n', got '%s'", result.Output)
	}
}

func TestExecuteFailure(t *testing.T) {
	e := New()
	result, err := e.Execute(context.Background(), "exit 42")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.ExitCode != 42 {
		t.Fatalf("expected exit code 42, got %d", result.ExitCode)
	}
}

func TestXrayStatusCommand(t *testing.T) {
	e := New()
	result, err := e.Execute(context.Background(), "xray:status")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.ExitCode != 0 {
		t.Fatalf("expected exit code 0, got %d", result.ExitCode)
	}
}

func TestFirewallStatusCommand(t *testing.T) {
	e := New()
	result, err := e.Execute(context.Background(), "firewall:status")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.ExitCode != 0 {
		t.Fatalf("expected exit code 0, got %d", result.ExitCode)
	}
}
