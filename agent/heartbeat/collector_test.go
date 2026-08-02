package heartbeat

import (
	"testing"
)

func TestNewCollector(t *testing.T) {
	c := NewCollector()
	if c == nil {
		t.Fatal("NewCollector returned nil")
	}
}

func TestMetricsStruct(t *testing.T) {
	m := Metrics{
		CPUPercent:    45.5,
		RAMTotal:      8192,
		RAMUsed:       4096,
		RAMAvailable:  4096,
		DiskTotal:     102400,
		DiskUsed:      51200,
		NetRXBytes:    map[string]uint64{"eth0": 1000},
		NetTXBytes:    map[string]uint64{"eth0": 500},
		UptimeSeconds: 3600,
	}
	if m.CPUPercent != 45.5 {
		t.Fatalf("expected 45.5, got %f", m.CPUPercent)
	}
	if m.NetRXBytes["eth0"] != 1000 {
		t.Fatalf("expected 1000, got %d", m.NetRXBytes["eth0"])
	}
}

func TestParseMemValue(t *testing.T) {
	v := parseMemValue("MemTotal:       8192000 kB")
	if v == 0 {
		t.Fatal("expected non-zero value")
	}
}
