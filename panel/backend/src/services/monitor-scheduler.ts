import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/index.js';
import { agentManager } from './agent-manager.js';
import { pendingChecks } from './monitor-state.js';
import { sendAlertToAll } from './telegram-bot.js';

const SCHEDULER_INTERVAL = 30000; // base tick every 30s
const PENDING_TIMEOUT_MS = 60000; // 60s before a stale pending check is retried
const ALERT_AFTER_SECONDS = 60;   // grace period: alert only if still down after this

let intervalId: ReturnType<typeof setInterval> | null = null;

/** Tracks last check time per target so we can respect check_interval */
const lastCheckTime = new Map<string, number>();

export function startMonitorScheduler(): void {
  if (intervalId) return;
  console.log('[monitor] Starting scheduler...');
  intervalId = setInterval(checkTargets, SCHEDULER_INTERVAL);
}

export function stopMonitorScheduler(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
    console.log('[monitor] Scheduler stopped');
  }
}

function checkTargets(): void {
  try {
    const db = getDb();
    const targets = db.prepare(
      "SELECT * FROM monitor_targets WHERE enabled = 1"
    ).all() as any[];
    const now = Date.now();

    // Alert unresolved downtimes past the grace period (once per event)
    const toAlert = db.prepare(`
      SELECT de.*, a.name AS agent_name FROM downtime_events de
      LEFT JOIN agents a ON a.id = de.agent_id
      WHERE de.resolved = 0 AND de.alerted = 0
        AND (strftime('%s','now') - strftime('%s', de.down_at)) >= ?
    `).all(ALERT_AFTER_SECONDS) as any[];
    for (const ev of toAlert) {
      db.prepare('UPDATE downtime_events SET alerted = 1 WHERE id = ?').run(ev.id);
      const mins = Math.round((now - new Date(ev.down_at + 'Z').getTime()) / 60000);
      sendAlertToAll(
        `🚨 *Servicio Caído*\n` +
        `━━━━━━━━━━━━━━━━━━━\n` +
        `📛 *${ev.label || ev.target}* (${ev.type})\n` +
        `🖥️ VPS: ${ev.agent_name || ev.agent_id}\n` +
        `⏱️ Caído desde hace ~${Math.max(mins, 1)} min\n\n` +
        `_Te avisaré cuando se recupere._`
      ).catch(() => {});
    }

    // Prune stale pending checks (agent never responded)
    for (const [cmdId, entry] of pendingChecks) {
      if (now - entry.since > PENDING_TIMEOUT_MS) {
        pendingChecks.delete(cmdId);
        db.prepare(
          "UPDATE command_logs SET status = ?, output = ?, completed_at = datetime('now') WHERE id = ?"
        ).run('timeout', 'Check timed out (pending > 60s)', cmdId);
      }
    }

    for (const target of targets) {
      if (!agentManager.isOnline(target.agent_id)) continue;

      // Respect per-target check_interval
      const lastTime = lastCheckTime.get(target.id) ?? 0;
      if (now - lastTime < (target.check_interval || 30) * 1000) continue;

      // Check if there's already a pending check for this target
      let hasPending = false;
      for (const [, v] of pendingChecks) {
        if (v.targetId === target.id) { hasPending = true; break; }
      }
      if (hasPending) continue;

      // Build check command based on type
      const command = buildCheckCommand(target.type, target.target);
      const commandId = uuidv4();

      db.prepare(
        'INSERT INTO command_logs (id, agent_id, command, command_type, status) VALUES (?, ?, ?, ?, ?)'
      ).run(commandId, target.agent_id, command, 'monitor', 'pending');

      const sent = agentManager.sendCommand(target.agent_id, {
        type: 'exec',
        command_id: commandId,
        command,
      });

      if (sent) {
        pendingChecks.set(commandId, { targetId: target.id, since: Date.now() });
        lastCheckTime.set(target.id, now);
      } else {
        db.prepare(
          "UPDATE command_logs SET status = ?, output = ?, completed_at = datetime('now') WHERE id = ?"
        ).run('failed', 'Agent offline', commandId);
      }
    }
  } catch (err) {
    console.error('[monitor] Error in checkTargets:', err);
  }
}

function buildCheckCommand(type: string, target: string): string {
  switch (type) {
    case 'service':
      return `exec:systemctl is-active '${escapeShell(target)}'`;
    case 'tcp_port':
      return `exec:ss -tlnpH | grep -q ':${escapeShell(target)} '`;
    case 'tcp_connect':
      return `exec:timeout 5 bash -c 'echo > /dev/tcp/${escapeShell(target)}' 2>/dev/null`;
    case 'http':
      return `exec:curl -s -o /dev/null -w "%{http_code}" --max-time 10 '${escapeShell(target)}'`;
    default:
      return `exec:echo unknown-type`;
  }
}

export function processMonitorResult(commandId: string, output: string, exitCode: number): void {
  const pending = pendingChecks.get(commandId);
  if (!pending) return;
  pendingChecks.delete(commandId);

  const db = getDb();
  const target = db.prepare('SELECT * FROM monitor_targets WHERE id = ?').get(pending.targetId) as any;
  if (!target) return;

  const isUp = evalCheckResult(target.type, output, exitCode);

  // Find the latest unresolved event for this target
  const currentEvent = db.prepare(
    "SELECT * FROM downtime_events WHERE target_id = ? AND resolved = 0 ORDER BY down_at DESC LIMIT 1"
  ).get(target.id) as any;

  const now = new Date().toISOString().replace('T', ' ').split('.')[0];

  if (!isUp && !currentEvent) {
    // Just went down
    const eventId = uuidv4();
    db.prepare(`
      INSERT INTO downtime_events (id, target_id, agent_id, type, target, label, down_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(eventId, target.id, target.agent_id, target.type, target.target, target.label, now);
    console.log(`[monitor] DOWN: ${target.label || target.target} (${target.type}) on ${target.agent_id}`);
  } else if (isUp && currentEvent) {
    // Recovered
    const downAt = new Date(currentEvent.down_at).getTime();
    const upAt = new Date(now).getTime();
    const duration = Math.floor((upAt - downAt) / 1000);
    db.prepare(
      "UPDATE downtime_events SET up_at = ?, duration_seconds = ?, resolved = 1 WHERE id = ?"
    ).run(now, duration, currentEvent.id);
    console.log(`[monitor] UP: ${target.label || target.target} (${target.type}) on ${target.agent_id} (was down ${duration}s)`);
    // Recovery alert — only if the downtime was long enough to have been alerted
    if (currentEvent.alerted) {
      const agentRow = db.prepare('SELECT name FROM agents WHERE id = ?').get(target.agent_id) as { name: string } | undefined;
      const durStr = duration >= 3600
        ? `${Math.floor(duration / 3600)}h ${Math.floor((duration % 3600) / 60)}m`
        : duration >= 60 ? `${Math.floor(duration / 60)}m ${duration % 60}s` : `${duration}s`;
      sendAlertToAll(
        `✅ *Servicio Recuperado*\n` +
        `━━━━━━━━━━━━━━━━━━━\n` +
        `📛 *${target.label || target.target}* (${target.type})\n` +
        `🖥️ VPS: ${agentRow?.name || target.agent_id}\n` +
        `⏱️ Estuvo caído: ${durStr}`
      ).catch(() => {});
    }
  }
}

function evalCheckResult(type: string, output: string, exitCode: number): boolean {
  switch (type) {
    case 'service':
      return output.trim() === 'active';
    case 'tcp_port':
      return exitCode === 0;
    case 'tcp_connect':
      return exitCode === 0;
    case 'http': {
      const code = parseInt(output.trim());
      return !isNaN(code) && code >= 200 && code < 400;
    }
    default:
      return true;
  }
}

function escapeShell(s: string): string {
  return s.replace(/'/g, "'\\''");
}
