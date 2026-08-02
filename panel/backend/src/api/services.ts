import { Router, Request, Response } from 'express';
import { getDb } from '../db/index.js';
import { dispatchCommand } from '../services/command-exec.js';

const router = Router();

// GET /api/agents/:id/services — list services
router.get('/:id/services', (req: Request, res: Response) => {
  try {
    const result = dispatchCommand(req.params.id, 'service:list');
    if (!result) {
      return res.status(503).json({ error: 'Agent offline' });
    }
    res.json({ command_id: result.commandId, status: 'pending' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/agents/:id/services/:service/:action
const SERVICE_NAME_RE = /^[a-zA-Z0-9_\-:.+\/@]+$/;
router.post('/:id/services/:service/:action', (req: Request, res: Response) => {
  const action = req.params.action;
  const service = req.params.service;
  if (!['start', 'stop', 'restart', 'enable', 'disable'].includes(action)) {
    return res.status(400).json({ error: `Invalid action: ${action}` });
  }
  if (!SERVICE_NAME_RE.test(service) || service.length > 256) {
    return res.status(400).json({ error: 'Invalid service name' });
  }
  try {
    const cmd = `service:${action} ${service}`;
    const result = dispatchCommand(req.params.id, cmd);
    if (!result) {
      return res.status(503).json({ error: 'Agent offline' });
    }
    res.json({ command_id: result.commandId, status: 'pending' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
