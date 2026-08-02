import { Router, Request, Response } from 'express';
import { getDb } from '../db/index.js';
import { dispatchCommand } from '../services/command-exec.js';

const router = Router();

// GET /api/agents/:id/xray — cached info (agent pushes xray_status every 5 min)
router.get('/:id/xray', (req: Request, res: Response) => {
  const { id } = req.params;
  const agent = getDb().prepare('SELECT id, xray_info, xray_updated_at FROM agents WHERE id = ?').get(id) as any;
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  try {
    const xrayInfo = agent.xray_info ? JSON.parse(agent.xray_info) : null;
    res.json({ agent_id: id, xray: xrayInfo, updated_at: agent.xray_updated_at });
  } catch { res.json({ agent_id: id, xray: null }); }
});

// POST /api/agents/:id/xray/refresh — ask the agent for fresh info NOW
router.post('/:id/xray/refresh', (req: Request, res: Response) => {
  const result = dispatchCommand(req.params.id, 'xray:info');
  if (!result) return res.status(503).json({ error: 'Agent offline' });
  res.json({ command_id: result.commandId, status: 'pending' });
});

// POST /api/agents/:id/xray/update
router.post('/:id/xray/update', (req: Request, res: Response) => {
  const result = dispatchCommand(req.params.id, 'xray:update');
  if (!result) return res.status(503).json({ error: 'Agent offline' });
  res.json({ command_id: result.commandId, message: 'Update command sent' });
});

// GET /api/agents/:id/xray/logs?type=access|error
router.get('/:id/xray/logs', (req: Request, res: Response) => {
  const type = req.query.type === 'error' ? 'error' : 'access';
  const cmd = type === 'error' ? 'xray:logs error' : 'xray:logs';
  const result = dispatchCommand(req.params.id, cmd);
  if (!result) return res.status(503).json({ error: 'Agent offline' });
  res.json({ command_id: result.commandId, type, status: 'pending' });
});

export default router;
