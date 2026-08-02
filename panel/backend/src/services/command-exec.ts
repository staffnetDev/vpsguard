import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/index.js';
import { agentManager } from './agent-manager.js';
import { processMonitorResult } from './monitor-scheduler.js';

export function dispatchCommand(agentId: string, command: string): { commandId: string } | null {
  const commandType = command.startsWith('exec:') ? 'exec' : command;
  const commandId = uuidv4();

  const db = getDb();
  db.prepare(
    'INSERT INTO command_logs (id, agent_id, command, command_type, status) VALUES (?, ?, ?, ?, ?)'
  ).run(commandId, agentId, command, commandType, 'pending');

  const sent = agentManager.sendCommand(agentId, {
    type: 'exec',
    command_id: commandId,
    command,
  });

  if (!sent) {
    db.prepare('UPDATE command_logs SET status = ?, output = ?, completed_at = datetime(\'now\') WHERE id = ?')
      .run('failed', 'Agent offline', commandId);
    return null;
  }

  return { commandId };
}

export function handleCommandResult(agentId: string, commandId: string, output: string, exitCode: number): void {
  const db = getDb();
  const status = exitCode === 0 || (exitCode === -1 && output.length > 0) ? 'completed' : 'failed';

  // Update command log
  db.prepare(
    "UPDATE command_logs SET status = ?, output = ?, exit_code = ?, completed_at = datetime('now') WHERE id = ?"
  ).run(status, output, exitCode, commandId);

  // Check if this command was from a task
  const historyEntry = db.prepare(
    "SELECT id, task_id FROM task_history WHERE output = ? AND status = 'running' AND finished_at IS NULL"
  ).get(JSON.stringify({ command_id: commandId })) as any;

  const command = db.prepare('SELECT command_type FROM command_logs WHERE id = ?').get(commandId) as any;
  if (command?.command_type === 'monitor') {
    processMonitorResult(commandId, output, exitCode);
    return;
  }

  if (historyEntry) {
    // Update task history
    db.prepare(
      "UPDATE task_history SET status = ?, output = ?, finished_at = datetime('now') WHERE id = ?"
    ).run(status, output, historyEntry.id);

    // Update task
    const prevRuns = db.prepare("SELECT run_count FROM tasks WHERE id = ?").get(historyEntry.task_id) as any;
    if (prevRuns) {
      db.prepare(
        "UPDATE tasks SET status = ?, last_run_at = datetime('now'), last_result = ?, run_count = ? WHERE id = ?"
      ).run(status, status, (prevRuns.run_count || 0) + 1, historyEntry.task_id);
    }
  }
}
