import { Router, Request, Response } from 'express';
import { getDb } from '../db/index.js';

const router = Router();

// GET /api/logs — all commands from all agents, newest first
router.get('/', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
    const offset = parseInt(req.query.offset as string) || 0;
    const agent = req.query.agent as string;
    const status = req.query.status as string;

    let query = 'SELECT * FROM command_logs';
    const conditions: string[] = [];
    const params: any[] = [];

    if (agent) { conditions.push('agent_id = ?'); params.push(agent); }
    if (status) { conditions.push('status = ?'); params.push(status); }

    if (conditions.length > 0) query += ' WHERE ' + conditions.join(' AND ');
    query += ' ORDER BY requested_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const rows = db.prepare(query).all(...params);
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/logs/agents — list unique agent IDs that have logs
router.get('/agents', (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const rows = db.prepare('SELECT DISTINCT agent_id FROM command_logs ORDER BY agent_id').all() as { agent_id: string }[];
    res.json(rows.map(r => r.agent_id));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
