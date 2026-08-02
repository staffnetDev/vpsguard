import { Router } from 'express';
import { getDb } from '../db/index.js';
import { dispatchCommand } from '../services/command-exec.js';

const router = Router();

router.post('/:id/command', (req, res) => {
  const { command } = req.body as { command?: string };
  if (!command) {
    res.status(400).json({ error: 'command is required' });
    return;
  }

  // exec: commands are allowed for admin users

  const result = dispatchCommand(req.params.id, command);
  if (!result) {
    res.status(503).json({ error: 'Agent is offline' });
    return;
  }

  res.json({ command_id: result.commandId, status: 'pending' });
});

router.get('/:id/commands', (req, res) => {
  const db = getDb();
  const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
  const commands = db.prepare(`
    SELECT * FROM command_logs WHERE agent_id = ? ORDER BY requested_at DESC LIMIT ?
  `).all(req.params.id, limit);
  res.json(commands);
});

router.get('/commands/:id', (req, res) => {
  const db = getDb();
  const cmd = db.prepare('SELECT * FROM command_logs WHERE id = ?').get(req.params.id);
  if (!cmd) {
    res.status(404).json({ error: 'Command not found' });
    return;
  }
  res.json(cmd);
});

// GET /api/commands/bulk?ids=id1,id2,id3
router.get('/bulk', (req, res) => {
  const ids = ((req.query.ids as string) || '').split(',').filter(Boolean);
  if (ids.length === 0) { res.json([]); return; }
  const db = getDb();
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.prepare(`SELECT * FROM command_logs WHERE id IN (${placeholders})`).all(...ids);
  res.json(rows);
});

export default router;
