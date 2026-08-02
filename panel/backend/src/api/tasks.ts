import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/index.js';
import { dispatchCommand } from '../services/command-exec.js';

const router = Router();

// GET /api/tasks — list all tasks with agent info
router.get('/', (_req, res) => {
  const db = getDb();
  const tasks = db.prepare(`
    SELECT t.*, a.name as agent_name, a.status as agent_status
    FROM tasks t
    LEFT JOIN agents a ON a.id = t.agent_id
    ORDER BY t.created_at DESC
  `).all();
  res.json(tasks);
});

// GET /api/tasks/:id — get single task
router.get('/:id', (req, res) => {
  const db = getDb();
  const task = db.prepare(`
    SELECT t.*, a.name as agent_name, a.status as agent_status
    FROM tasks t
    LEFT JOIN agents a ON a.id = t.agent_id
    WHERE t.id = ?
  `).get(req.params.id);
  if (!task) { res.status(404).json({ error: 'Task not found' }); return; }
  res.json(task);
});

// GET /api/tasks/:id/history — get task execution history
router.get('/:id/history', (req, res) => {
  const db = getDb();
  const history = db.prepare(
    'SELECT * FROM task_history WHERE task_id = ? ORDER BY started_at DESC LIMIT 50'
  ).all(req.params.id);
  res.json(history);
});

// POST /api/tasks — create task
router.post('/', (req, res) => {
  const { agent_id, name, command, schedule_type, schedule_value } = req.body as {
    agent_id?: string; name?: string; command?: string;
    schedule_type?: string; schedule_value?: number;
  };
  if (!agent_id || !name || !command) {
    res.status(400).json({ error: 'agent_id, name, and command are required' });
    return;
  }
  const type = schedule_type === 'hours' ? 'hours' : 'minutes';
  const value = Math.max(1, Math.min(1440, schedule_value || 60));
  
  const db = getDb();
  const id = uuidv4();
  db.prepare(`
    INSERT INTO tasks (id, agent_id, name, command, schedule_type, schedule_value)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, agent_id, name, command, type, value);
  
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  res.status(201).json(task);
});

// PUT /api/tasks/:id — update task
router.put('/:id', (req, res) => {
  const { name, command, schedule_type, schedule_value } = req.body as {
    name?: string; command?: string; schedule_type?: string; schedule_value?: number;
  };
  const db = getDb();
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id) as any;
  if (!existing) { res.status(404).json({ error: 'Task not found' }); return; }

  db.prepare(`
    UPDATE tasks SET
      name = ?, command = ?, schedule_type = ?, schedule_value = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    name ?? existing.name,
    command ?? existing.command,
    schedule_type ?? existing.schedule_type,
    schedule_value ?? existing.schedule_value,
    req.params.id
  );
  
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  res.json(task);
});

// DELETE /api/tasks/:id — delete task
router.delete('/:id', (req, res) => {
  const db = getDb();
  // Delete history first
  db.prepare('DELETE FROM task_history WHERE task_id = ?').run(req.params.id);
  const result = db.prepare('DELETE FROM tasks WHERE id = ?').run(req.params.id);
  if (result.changes === 0) { res.status(404).json({ error: 'Task not found' }); return; }
  res.json({ success: true });
});

// POST /api/tasks/:id/execute — execute task NOW
router.post('/:id/execute', (req, res) => {
  const db = getDb();
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id) as any;
  if (!task) { res.status(404).json({ error: 'Task not found' }); return; }

  const historyId = uuidv4();
  db.prepare(`
    INSERT INTO task_history (id, task_id, status, started_at)
    VALUES (?, ?, 'running', datetime('now'))
  `).run(historyId, task.id);

  // Update task status
  db.prepare("UPDATE tasks SET status = 'running', updated_at = datetime('now') WHERE id = ?")
    .run(task.id);

  // Dispatch command via existing system
  const result = dispatchCommand(task.agent_id, task.command);
  if (!result) {
    db.prepare(`
      UPDATE task_history SET status = ?, output = ?, finished_at = datetime('now') WHERE id = ?
    `).run('failed', 'Agent offline', historyId);
    db.prepare("UPDATE tasks SET status = 'failed', updated_at = datetime('now') WHERE id = ?")
      .run(task.id);
    res.status(503).json({ error: 'Agent is offline', history_id: historyId });
    return;
  }

  // The command result will be handled asynchronously via WebSocket
  // We need to link the command_logs id to our task_history
  // Store command_id in task_history output so we can match it later
  db.prepare('UPDATE task_history SET output = ? WHERE id = ?')
    .run(JSON.stringify({ command_id: result.commandId }), historyId);

  res.json({ history_id: historyId, command_id: result.commandId, status: 'running' });
});

// POST /api/tasks/:id/stop — stop scheduled task (set status to stopped)
router.post('/:id/stop', (req, res) => {
  const db = getDb();
  const result = db.prepare("UPDATE tasks SET status = 'stopped', updated_at = datetime('now') WHERE id = ?")
    .run(req.params.id);
  if (result.changes === 0) { res.status(404).json({ error: 'Task not found' }); return; }
  res.json({ success: true });
});

export default router;
