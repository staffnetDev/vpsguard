import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db/index.js';
import { agentManager } from './services/agent-manager.js';

let intervalId: ReturnType<typeof setInterval> | null = null;

/**
 * Start the task scheduler.
 * Checks every 30 seconds for due tasks and executes them.
 */
export function startScheduler(): void {
  if (intervalId) return; // already running
  console.log('[scheduler] Starting task scheduler...');
  intervalId = setInterval(checkDueTasks, 30000);
}

export function stopScheduler(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
    console.log('[scheduler] Stopped');
  }
}

function checkDueTasks(): void {
  const db = getDb();
  
  // Find tasks that are:
  // - status = 'pending' or 'completed' or 'failed'
  // - and are due to run again
  const tasks = db.prepare(`
    SELECT * FROM tasks 
    WHERE status IN ('pending', 'completed', 'failed')
    AND (
      last_run_at IS NULL
      OR 
      CASE schedule_type
        WHEN 'minutes' THEN datetime('now') > datetime(last_run_at, '+' || schedule_value || ' minutes')
        WHEN 'hours' THEN datetime('now') > datetime(last_run_at, '+' || schedule_value || ' hours')
        ELSE 0
      END
    )
  `).all() as any[];

  for (const task of tasks) {
    const agentOnline = agentManager.isOnline(task.agent_id);
    if (!agentOnline) {
      // Agent offline - mark task as failed
      db.prepare("UPDATE tasks SET status = 'failed', last_result = 'agent_offline' WHERE id = ?")
        .run(task.id);
      continue;
    }

    // Create history entry
    const historyId = uuidv4();
    db.prepare(`
      INSERT INTO task_history (id, task_id, status, started_at)
      VALUES (?, ?, 'running', datetime('now'))
    `).run(historyId, task.id);

    // Update task status
    db.prepare("UPDATE tasks SET status = 'running', updated_at = datetime('now') WHERE id = ?")
      .run(task.id);

    // Send command via WebSocket
    const commandId = uuidv4();
    db.prepare(
      'INSERT INTO command_logs (id, agent_id, command, command_type, status) VALUES (?, ?, ?, ?, ?)'
    ).run(commandId, task.agent_id, task.command, 'exec', 'pending');

    const sent = agentManager.sendCommand(task.agent_id, {
      type: 'exec',
      command_id: commandId,
      command: task.command,
    });

    if (!sent) {
      db.prepare(`
        UPDATE task_history SET status = ?, output = ?, finished_at = datetime('now') WHERE id = ?
      `).run('failed', 'Agent offline', historyId);
      db.prepare("UPDATE tasks SET status = 'failed', last_result = 'agent_offline' WHERE id = ?")
        .run(task.id);
      continue;
    }

    // Link command_logs id to task_history entry
    db.prepare('UPDATE task_history SET output = ? WHERE id = ?')
      .run(JSON.stringify({ command_id: commandId }), historyId);
  }
}
