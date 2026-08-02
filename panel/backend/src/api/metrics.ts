import { Router } from 'express';
import { getDb } from '../db/index.js';

const router = Router();

router.get('/:id/metrics', (req, res) => {
  const db = getDb();
  const from = req.query.from as string;
  const to = req.query.to as string;

  let query = 'SELECT * FROM metrics WHERE agent_id = ?';
  const params: (string | number)[] = [req.params.id];

  if (from) {
    query += ' AND collected_at >= ?';
    params.push(from);
  }
  if (to) {
    query += ' AND collected_at <= ?';
    params.push(to);
  }
  query += ' ORDER BY collected_at ASC LIMIT 500';

  const metrics = db.prepare(query).all(...params);
  res.json(metrics);
});

router.get('/:id/metrics/latest', (req, res) => {
  const db = getDb();
  const metric = db.prepare(`
    SELECT * FROM metrics WHERE agent_id = ? ORDER BY collected_at DESC LIMIT 1
  `).get(req.params.id);

  if (!metric) {
    res.status(404).json({ error: 'No metrics found' });
    return;
  }
  res.json(metric);
});

export default router;
