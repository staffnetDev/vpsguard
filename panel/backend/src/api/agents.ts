import { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/index.js';
import { agentManager } from '../services/agent-manager.js';
import { dispatchCommand } from '../services/command-exec.js';
import { encryptToken } from '../auth/token-crypto.js';

const router = Router();

// GET /api/agents
router.get('/', (_req, res) => {
  const db = getDb();
  const agents = db.prepare(`
    SELECT a.id, a.name, a.ip, a.os_info, a.status, a.last_heartbeat, a.registered_at,
           a.config_services, a.xray_info, a.xray_updated_at, a.firewall_info, a.firewall_updated_at,
           a.agent_version,
           m.cpu, m.ram_used, m.ram_total, m.disk_used, m.disk_total,
           m.net_rx_bytes, m.net_tx_bytes, m.uptime_seconds, m.services_status
    FROM agents a
    LEFT JOIN (
      SELECT agent_id, cpu, ram_used, ram_total, disk_used, disk_total,
             net_rx_bytes, net_tx_bytes, uptime_seconds, services_status
      FROM metrics
      WHERE id IN (SELECT MAX(id) FROM metrics GROUP BY agent_id)
    ) m ON a.id = m.agent_id
    ORDER BY a.registered_at DESC
  `).all();
  res.json((agents as Record<string, unknown>[]).map(a => ({
    ...a, online: agentManager.isOnline(a.id as string)
  })));
});

// POST /api/agents - crear
router.post('/', (req, res) => {
  const { id, name, ip } = req.body as { id?: string; name?: string; ip?: string };
  if (!id) { res.status(400).json({ error: 'id is required' }); return; }
  const db = getDb();
  const token = `vps-${crypto.randomBytes(20).toString('hex')}`;
  const hash = bcrypt.hashSync(token, 10);
  
  db.prepare('INSERT OR REPLACE INTO agents (id, token, token_hash, name, ip, status) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, encryptToken(token), hash, name || id, ip || '', 'offline');
  
  res.json({ id, token, message: 'Agent created. Save this token now — it will NOT be shown again.' });
});

// POST /api/agents/bulk/command
router.post('/bulk/command', (req, res) => {
  const { agent_ids, command } = req.body as { agent_ids?: string[]; command?: string };
  if (!agent_ids?.length) { res.status(400).json({ error: 'agent_ids array required' }); return; }
  if (!command) { res.status(400).json({ error: 'command required' }); return; }
  const results = agent_ids.map(id => {
    const r = dispatchCommand(id, command);
    return { agent_id: id, command_id: r?.commandId || null, status: r ? 'pending' : 'offline' };
  });
  res.json({ results });
});

// GET /api/agents/:id — never returns token
router.get('/:id', (req, res) => {
  const db = getDb();
  const agent = db.prepare(`
    SELECT a.id, a.name, a.ip, a.os_info, a.status, a.last_heartbeat, a.registered_at,
           a.config_services, a.xray_info, a.xray_updated_at, a.firewall_info, a.firewall_updated_at,
           a.agent_version,
           m.cpu, m.ram_used, m.ram_total, m.disk_used, m.disk_total,
           m.net_rx_bytes, m.net_tx_bytes, m.uptime_seconds, m.services_status
    FROM agents a
    LEFT JOIN (
      SELECT agent_id, cpu, ram_used, ram_total, disk_used, disk_total,
             net_rx_bytes, net_tx_bytes, uptime_seconds, services_status
      FROM metrics
      WHERE id IN (SELECT MAX(id) FROM metrics GROUP BY agent_id)
    ) m ON a.id = m.agent_id
    WHERE a.id = ?
  `).get(req.params.id) as Record<string, unknown> | undefined;
  if (!agent) { res.status(404).json({ error: 'Agent not found' }); return; }
  res.json({ ...agent, online: agentManager.isOnline(req.params.id) });
});

// PUT /api/agents/:id
router.put('/:id', (req, res) => {
  const { name, ip } = req.body as { name?: string; ip?: string };
  const db = getDb();
  if (!db.prepare('SELECT id FROM agents WHERE id = ?').get(req.params.id)) {
    res.status(404).json({ error: 'Agent not found' }); return;
  }
  db.prepare('UPDATE agents SET name = COALESCE(?, name), ip = COALESCE(?, ip) WHERE id = ?').run(name || null, ip || null, req.params.id);
  res.json({ message: 'Updated' });
});

// GET /api/agents/:id/watch
router.get('/:id/watch', (req, res) => {
  const db = getDb();
  const agent = db.prepare('SELECT watch_services FROM agents WHERE id = ?').get(req.params.id) as { watch_services: string } | undefined;
  if (!agent) { res.status(404).json({ error: 'Agent not found' }); return; }
  try {
    const services = JSON.parse(agent.watch_services || '[]');
    res.json({ agent_id: req.params.id, services: Array.isArray(services) ? services : [] });
  } catch {
    res.json({ agent_id: req.params.id, services: [] });
  }
});

// PUT /api/agents/:id/watch
router.put('/:id/watch', (req, res) => {
  const { services } = req.body as { services?: string[] };
  if (!Array.isArray(services)) { res.status(400).json({ error: 'services array required' }); return; }
  const db = getDb();
  if (!db.prepare('SELECT id FROM agents WHERE id = ?').get(req.params.id)) {
    res.status(404).json({ error: 'Agent not found' }); return;
  }
  db.prepare('UPDATE agents SET watch_services = ? WHERE id = ?').run(JSON.stringify(services), req.params.id);
  // Sync the agent's heartbeat monitor with the new watch list
  if (services.length > 0) dispatchCommand(req.params.id, `agent:watch ${services.join(',')}`);
  res.json({ agent_id: req.params.id, services });
});

// DELETE /api/agents/:id
router.delete('/:id', (req, res) => {
  const db = getDb();
  if (!db.prepare('SELECT id FROM agents WHERE id = ?').get(req.params.id)) {
    res.status(404).json({ error: 'Agent not found' }); return;
  }
  db.prepare('DELETE FROM command_logs WHERE agent_id = ?').run(req.params.id);
  db.prepare('DELETE FROM metrics WHERE agent_id = ?').run(req.params.id);
  db.prepare('DELETE FROM ssh_logs WHERE agent_id = ?').run(req.params.id);
  db.prepare('DELETE FROM agents WHERE id = ?').run(req.params.id);
  agentManager.removeConnection(req.params.id);
  res.json({ message: 'Deleted' });
});

export default router;
