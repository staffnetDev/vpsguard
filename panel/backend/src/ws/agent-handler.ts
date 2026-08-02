import { getDb } from '../db/index.js';
import { handleCommandResult, dispatchCommand } from '../services/command-exec.js';
import { encryptToken } from '../auth/token-crypto.js';

interface AgentMessage {
  type: string;
  agent_id?: string;
  token?: string;
  version?: string;
  metrics?: Record<string, unknown>;
  services?: Record<string, unknown>;
  command_id?: string;
  output?: string;
  exit_code?: number;
  command?: string;
}

export function handleAgentMessage(agentId: string, message: AgentMessage): void {
  const db = getDb();

  switch (message.type) {
    case 'register': {
      const existing = db.prepare('SELECT id FROM agents WHERE id = ?').get(agentId);
      if (!existing) {
        db.prepare(
          'INSERT INTO agents (id, token, agent_version, status) VALUES (?, ?, ?, ?)'
        ).run(agentId, encryptToken(message.token || ''), message.version || '', 'online');
      } else {
        db.prepare('UPDATE agents SET status = ?, agent_version = ?, last_heartbeat = datetime(\'now\') WHERE id = ?')
          .run('online', message.version || '', agentId);
      }
      // Push the panel's watch list so the agent's heartbeat monitors the same services
      try {
        const row = db.prepare('SELECT watch_services FROM agents WHERE id = ?').get(agentId) as { watch_services: string } | undefined;
        const watched = JSON.parse(row?.watch_services || '[]');
        if (Array.isArray(watched) && watched.length > 0) {
          // Small delay so the agent finishes its connect handshake first
          setTimeout(() => dispatchCommand(agentId, `agent:watch ${watched.join(',')}`), 2000);
        }
      } catch { /* watch list optional */ }
      break;
    }

    case 'heartbeat': {
      const metrics = message.metrics as Record<string, unknown> | undefined;
      if (metrics) {
        const servicesJson = message.services ? JSON.stringify(message.services) : '{}';
        const netRx = extractMapSum(metrics['net_rx_bytes']);
        const netTx = extractMapSum(metrics['net_tx_bytes']);

        db.prepare(`
          INSERT INTO metrics (agent_id, cpu, ram_total, ram_used, disk_total, disk_used, net_rx_bytes, net_tx_bytes, uptime_seconds, services_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          agentId,
          metrics['cpu_percent'] ?? 0,
          metrics['ram_total'] ?? 0,
          metrics['ram_used'] ?? 0,
          metrics['disk_total'] ?? 0,
          metrics['disk_used'] ?? 0,
          netRx,
          netTx,
          metrics['uptime_seconds'] ?? 0,
          servicesJson,
        );

        db.prepare('UPDATE agents SET status = ?, last_heartbeat = datetime(\'now\') WHERE id = ?')
          .run('online', agentId);
      }
      break;
    }

    case 'xray_status': {
      const data = message.metrics;
      if (data) {
        db.prepare('UPDATE agents SET xray_info = ?, xray_updated_at = datetime(\'now\') WHERE id = ?')
          .run(JSON.stringify(data), agentId);
      }
      break;
    }

    case 'firewall_status': {
      const data = message.metrics;
      if (data) {
        db.prepare('UPDATE agents SET firewall_info = ?, firewall_updated_at = datetime(\'now\') WHERE id = ?')
          .run(JSON.stringify(data), agentId);
      }
      break;
    }

    case 'command_result': {
      if (message.command_id) {
        handleCommandResult(agentId, message.command_id, message.output || '', message.exit_code ?? -1);
      }
      break;
    }

    default:
      break;
  }
}

function extractMapSum(value: unknown): number {
  if (typeof value === 'object' && value !== null) {
    let sum = 0;
    for (const v of Object.values(value as Record<string, unknown>)) {
      if (typeof v === 'number') sum += v;
    }
    return sum;
  }
  return typeof value === 'number' ? value : 0;
}
