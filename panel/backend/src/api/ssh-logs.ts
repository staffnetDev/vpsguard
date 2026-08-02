import { Router } from 'express';
import { getDb } from '../db/index.js';

const router = Router();

router.get('/', (req, res) => {
  const db = getDb();
  const agentId = req.query.agent_id as string;
  let query = 'SELECT * FROM ssh_logs';
  const params: string[] = [];
  if (agentId) { query += ' WHERE agent_id = ?'; params.push(agentId); }
  query += ' ORDER BY last_seen DESC LIMIT 100';
  res.json(db.prepare(query).all(...params));
});

router.get('/attacks', (_req, res) => {
  const db = getDb();
  const attacks = db.prepare(`
    SELECT ip, COUNT(*) as attempts, GROUP_CONCAT(DISTINCT username) as users,
           MIN(first_seen) as first_seen, MAX(last_seen) as last_seen
    FROM ssh_logs WHERE status = 'failed'
    GROUP BY ip ORDER BY attempts DESC LIMIT 20
  `).all();
  res.json(attacks);
});

export default router;
