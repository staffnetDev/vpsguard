import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/index.js';

const router = Router();

// GET /api/monitor/targets — all targets
router.get('/targets', (_req, res) => {
  const db = getDb();
  const targets = db.prepare(`
    SELECT mt.*, a.name as agent_name, a.online as agent_online,
      (SELECT COUNT(*) FROM downtime_events WHERE target_id = mt.id AND resolved = 0) as current_down
    FROM monitor_targets mt
    LEFT JOIN (
      SELECT id, name, status = 'online' as online FROM agents
    ) a ON a.id = mt.agent_id
    ORDER BY mt.created_at DESC
  `).all();
  res.json(targets);
});

// POST /api/monitor/targets — create
router.post('/targets', (req, res) => {
  const { agent_id, type, target, label, check_interval } = req.body as {
    agent_id?: string; type?: string; target?: string; label?: string; check_interval?: number;
  };
  if (!agent_id || !type || !target) {
    res.status(400).json({ error: 'agent_id, type, and target are required' });
    return;
  }
  const validTypes = ['service', 'tcp_port', 'tcp_connect', 'http'];
  if (!validTypes.includes(type)) {
    res.status(400).json({ error: `Invalid type. Must be one of: ${validTypes.join(', ')}` });
    return;
  }

  const db = getDb();
  const id = uuidv4();
  db.prepare(`
    INSERT INTO monitor_targets (id, agent_id, type, target, label, check_interval)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, agent_id, type, target, label || target, check_interval || 30);

  const created = db.prepare('SELECT * FROM monitor_targets WHERE id = ?').get(id);
  res.json(created);
});

// PUT /api/monitor/targets/:id — update
router.put('/targets/:id', (req, res) => {
  const { label, target, enabled, check_interval } = req.body as {
    label?: string; target?: string; enabled?: number; check_interval?: number;
  };
  const db = getDb();
  const existing = db.prepare('SELECT * FROM monitor_targets WHERE id = ?').get(req.params.id) as any;
  if (!existing) { res.status(404).json({ error: 'Target not found' }); return; }

  db.prepare(`
    UPDATE monitor_targets SET
      label = ?, target = ?, enabled = ?, check_interval = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    label ?? existing.label,
    target ?? existing.target,
    enabled ?? existing.enabled,
    check_interval ?? existing.check_interval,
    req.params.id
  );

  const updated = db.prepare('SELECT * FROM monitor_targets WHERE id = ?').get(req.params.id);
  res.json(updated);
});

// DELETE /api/monitor/targets/:id
router.delete('/targets/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM monitor_targets WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// GET /api/monitor/events — downtime history
router.get('/events', (req, res) => {
  const db = getDb();
  const { target_id, agent_id, resolved, limit } = req.query as Record<string, string>;

  let sql = 'SELECT * FROM downtime_events WHERE 1=1';
  const params: any[] = [];

  if (target_id) { sql += ' AND target_id = ?'; params.push(target_id); }
  if (agent_id) { sql += ' AND agent_id = ?'; params.push(agent_id); }
  if (resolved !== undefined) { sql += ' AND resolved = ?'; params.push(resolved === '1' ? 1 : 0); }
  sql += ' ORDER BY down_at DESC';
  sql += ' LIMIT ?'; params.push(Math.min(parseInt(limit) || 100, 500));

  const events = db.prepare(sql).all(...params);
  res.json(events);
});

// GET /api/monitor/stats — summary stats
router.get('/stats', (_req, res) => {
  const db = getDb();

  const totalTargets = (db.prepare('SELECT COUNT(*) as c FROM monitor_targets WHERE enabled = 1').get() as any).c;
  const activeDowntimes = (db.prepare('SELECT COUNT(*) as c FROM downtime_events WHERE resolved = 0').get() as any).c;
  const totalIncidents = (db.prepare('SELECT COUNT(*) as c FROM downtime_events').get() as any).c;
  const avgRecovery = (db.prepare('SELECT AVG(duration_seconds) as avg FROM downtime_events WHERE resolved = 1').get() as any).avg;

  // Last 24h
  const last24h = (db.prepare(`
    SELECT COUNT(*) as c FROM downtime_events
    WHERE down_at >= datetime('now', '-1 day')
  `).get() as any).c;

  // Per-agent summary
  const perAgent = db.prepare(`
    SELECT agent_id, COUNT(*) as incidents,
      SUM(CASE WHEN resolved = 0 THEN 1 ELSE 0 END) as current_down
    FROM downtime_events
    WHERE down_at >= datetime('now', '-7 days')
    GROUP BY agent_id
  `).all();

  res.json({ totalTargets, activeDowntimes, totalIncidents, avgRecovery: Math.round(avgRecovery || 0), last24h, perAgent });
});

export default router;
