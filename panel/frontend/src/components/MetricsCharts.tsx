import { useRef, useEffect } from 'react';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

interface Metric {
  id: number;
  agent_id: string;
  cpu: number;
  ram_total: number;
  ram_used: number;
  disk_total: number;
  disk_used: number;
  net_rx_bytes: number;
  net_tx_bytes: number;
  uptime_seconds: number;
  collected_at: string;
}

export default function MetricsCharts({ metrics }: { metrics: Metric[] }) {
  const cpuRef = useRef<HTMLCanvasElement>(null);
  const ramRef = useRef<HTMLCanvasElement>(null);
  const netRef = useRef<HTMLCanvasElement>(null);
  const cpuChart = useRef<Chart | null>(null);
  const ramChart = useRef<Chart | null>(null);
  const netChart = useRef<Chart | null>(null);

  const labels = metrics.map(m => new Date(m.collected_at).toLocaleTimeString());
  const cpuData = metrics.map(m => m.cpu ?? 0);
  const ramPct = metrics.map(m => m.ram_total ? Number(((m.ram_used / m.ram_total) * 100).toFixed(1)) : 0);
  const rxData = metrics.map(m => m.net_rx_bytes ? Number((m.net_rx_bytes / 1024 / 1024).toFixed(2)) : 0);
  const txData = metrics.map(m => m.net_tx_bytes ? Number((m.net_tx_bytes / 1024 / 1024).toFixed(2)) : 0);

  useEffect(() => {
    if (!cpuRef.current || !ramRef.current || !netRef.current || metrics.length < 2) return;

    const chartOpts = (_title: string) => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: true, labels: { color: '#9ca3af', boxWidth: 12, padding: 8 } } },
      scales: {
        x: { ticks: { color: '#6b7280', maxTicksLimit: 8, font: { size: 10 } }, grid: { color: '#1f2937' } },
        y: { ticks: { color: '#6b7280', font: { size: 10 } }, grid: { color: '#1f2937' } },
      },
    });

    if (cpuChart.current) cpuChart.current.destroy();
    cpuChart.current = new Chart(cpuRef.current, {
      type: 'line', data: { labels, datasets: [{ label: 'CPU %', data: cpuData, borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.1)', fill: true, tension: 0.3, pointRadius: 0 }] },
      options: chartOpts('CPU'),
    });

    if (ramChart.current) ramChart.current.destroy();
    ramChart.current = new Chart(ramRef.current, {
      type: 'line', data: { labels, datasets: [{ label: 'RAM %', data: ramPct, borderColor: '#22c55e', backgroundColor: 'rgba(34,197,94,0.1)', fill: true, tension: 0.3, pointRadius: 0 }] },
      options: chartOpts('RAM'),
    });

    if (netChart.current) netChart.current.destroy();
    netChart.current = new Chart(netRef.current, {
      type: 'line', data: {
        labels,
        datasets: [
          { label: 'RX MB/s', data: rxData, borderColor: '#a855f7', backgroundColor: 'rgba(168,85,247,0.1)', fill: true, tension: 0.3, pointRadius: 0 },
          { label: 'TX MB/s', data: txData, borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.1)', fill: true, tension: 0.3, pointRadius: 0 },
        ]
      },
      options: chartOpts('Network'),
    });

    return () => {
      cpuChart.current?.destroy();
      ramChart.current?.destroy();
      netChart.current?.destroy();
    };
  }, [metrics, labels, cpuData, ramPct, rxData, txData]);

  if (metrics.length < 2) return null;

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-lg p-5 mb-6">
      <h3 className="font-semibold mb-4">📈 Historical Charts</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div><h4 className="text-sm text-gray-500 mb-2">CPU</h4><div className="h-40"><canvas ref={cpuRef} /></div></div>
        <div><h4 className="text-sm text-gray-500 mb-2">RAM</h4><div className="h-40"><canvas ref={ramRef} /></div></div>
        <div><h4 className="text-sm text-gray-500 mb-2">Network</h4><div className="h-40"><canvas ref={netRef} /></div></div>
      </div>
    </div>
  );
}
