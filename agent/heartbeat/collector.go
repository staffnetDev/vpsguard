package heartbeat

import (
	"bufio"
	"fmt"
	"math"
	"os"
	"strconv"
	"strings"
	"syscall"
)

type Metrics struct {
	CPUPercent    float64           `json:"cpu_percent"`
	RAMTotal      uint64            `json:"ram_total"`
	RAMUsed       uint64            `json:"ram_used"`
	RAMAvailable  uint64            `json:"ram_available"`
	DiskTotal     uint64            `json:"disk_total"`
	DiskUsed      uint64            `json:"disk_used"`
	NetRXBytes    map[string]uint64 `json:"net_rx_bytes"`
	NetTXBytes    map[string]uint64 `json:"net_tx_bytes"`
	UptimeSeconds uint64            `json:"uptime_seconds"`
}

type Collector struct {
	prevCPU IdleTotal
	prevNet map[string]NetStat
}

type IdleTotal struct {
	Idle  uint64
	Total uint64
}

type NetStat struct {
	RX uint64
	TX uint64
}

func NewCollector() *Collector {
	return &Collector{
		prevNet: make(map[string]NetStat),
	}
}

func (c *Collector) Collect() (*Metrics, error) {
	m := &Metrics{}

	cpu, err := readCPU()
	if err != nil {
		return nil, fmt.Errorf("cpu: %w", err)
	}

	if c.prevCPU.Total > 0 {
		diffIdle := cpu.Idle - c.prevCPU.Idle
		diffTotal := cpu.Total - c.prevCPU.Total
		if diffTotal > 0 {
			m.CPUPercent = math.Round((1.0-float64(diffIdle)/float64(diffTotal))*100.0*10) / 10
		}
	}
	c.prevCPU = cpu

	ram, err := readRAM()
	if err != nil {
		return nil, fmt.Errorf("ram: %w", err)
	}
	m.RAMTotal = ram.total
	m.RAMUsed = ram.used
	m.RAMAvailable = ram.available

	disk, err := readDisk()
	if err != nil {
		return nil, fmt.Errorf("disk: %w", err)
	}
	m.DiskTotal = disk.total
	m.DiskUsed = disk.used

	netStats, err := readNet()
	if err != nil {
		return nil, fmt.Errorf("net: %w", err)
	}
	m.NetRXBytes = make(map[string]uint64)
	m.NetTXBytes = make(map[string]uint64)
	for iface, stat := range netStats {
		if prev, ok := c.prevNet[iface]; ok {
			rx := stat.RX - prev.RX
			tx := stat.TX - prev.TX
			// Handle counter reset (interface down/up)
			if stat.RX >= prev.RX {
				m.NetRXBytes[iface] = rx
			}
			if stat.TX >= prev.TX {
				m.NetTXBytes[iface] = tx
			}
		} else {
			m.NetRXBytes[iface] = 0
			m.NetTXBytes[iface] = 0
		}
	}
	c.prevNet = netStats

	uptime, err := readUptime()
	if err != nil {
		return nil, fmt.Errorf("uptime: %w", err)
	}
	m.UptimeSeconds = uptime

	return m, nil
}

func readCPU() (IdleTotal, error) {
	f, err := os.Open("/proc/stat")
	if err != nil {
		return IdleTotal{}, err
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "cpu ") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 5 {
			continue
		}
		var total uint64
		for _, f := range fields[1:] {
			v, _ := strconv.ParseUint(f, 10, 64)
			total += v
		}
		idle, _ := strconv.ParseUint(fields[4], 10, 64)
		return IdleTotal{Idle: idle, Total: total}, nil
	}
	return IdleTotal{}, fmt.Errorf("cpu line not found in /proc/stat")
}

type ramInfo struct {
	total, used, available uint64
}

func readRAM() (ramInfo, error) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return ramInfo{}, err
	}
	defer f.Close()

	var info ramInfo
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := scanner.Text()
		switch {
		case strings.HasPrefix(line, "MemTotal:"):
			info.total = parseMemValue(line)
		case strings.HasPrefix(line, "MemAvailable:"):
			info.available = parseMemValue(line)
		}
	}
	info.used = info.total - info.available
	return info, nil
}

func parseMemValue(line string) uint64 {
	fields := strings.Fields(line)
	if len(fields) >= 2 {
		v, _ := strconv.ParseUint(fields[1], 10, 64)
		return v
	}
	return 0
}

type diskInfo struct {
	total, used uint64
}

func readDisk() (diskInfo, error) {
	var stat syscall.Statfs_t
	if err := syscall.Statfs("/", &stat); err != nil {
		return diskInfo{}, err
	}
	total := stat.Blocks * uint64(stat.Bsize) / (1024 * 1024)
	free := stat.Bavail * uint64(stat.Bsize) / (1024 * 1024)
	return diskInfo{total: total, used: total - free}, nil
}

// readNet reads /proc/net/dev and returns per-interface RX/TX bytes
func readNet() (map[string]NetStat, error) {
	f, err := os.Open("/proc/net/dev")
	if err != nil {
		return nil, err
	}
	defer f.Close()

	result := make(map[string]NetStat)
	scanner := bufio.NewScanner(f)
	// Skip first two header lines
	scanner.Scan()
	scanner.Scan()

	for scanner.Scan() {
		line := scanner.Text()
		fields := strings.Fields(line)
		if len(fields) < 10 {
			continue
		}
		iface := strings.TrimSuffix(fields[0], ":")
		rx, _ := strconv.ParseUint(fields[1], 10, 64)
		tx, _ := strconv.ParseUint(fields[9], 10, 64)
		result[iface] = NetStat{RX: rx, TX: tx}
	}
	return result, nil
}

func readUptime() (uint64, error) {
	data, err := os.ReadFile("/proc/uptime")
	if err != nil {
		return 0, err
	}
	fields := strings.Fields(string(data))
	if len(fields) == 0 {
		return 0, fmt.Errorf("empty uptime")
	}
	secs, err := strconv.ParseFloat(fields[0], 64)
	if err != nil {
		return 0, err
	}
	return uint64(secs), nil
}
