import { getDb } from '../db/index.js';
import { sendAlertToAll } from './telegram-bot.js';
import { agentManager } from './agent-manager.js';

export function checkAgentAlerts() {
  const db = getDb();
  const offline = db.prepare(
    "SELECT id, name, last_heartbeat FROM agents WHERE status = 'offline' AND last_heartbeat IS NOT NULL"
  ).all() as { id: string; name: string; last_heartbeat: string }[];

  for (const agent of offline) {
    const minutesOff = (Date.now() - new Date(agent.last_heartbeat + 'Z').getTime()) / 60000;
    if (minutesOff > 5) {
      sendAlertToAll(`🔴 *VPS Caído*: ${agent.name} (${agent.id})\nSin heartbeat por ${Math.round(minutesOff)} minutos`);
    }
  }
}

/* ─── Watched-service alerts (heartbeat-based) ────────────────────────────
 * Tracks each watched service per agent. If a service reports inactive for
 * longer than the grace period → Telegram alert. When it comes back → recovery
 * alert with the total downtime. State is in-memory: a panel restart resets
 * tracking but never spams duplicate alerts.
 */

const GRACE_MS = 60_000; // service must be down this long before alerting

interface SvcState {
  downSince: number;
  alerted: boolean;
}

const svcStates = new Map<string, SvcState>(); // key: agentId:serviceName

export function checkWatchedServiceAlerts() {
  const db = getDb();
  const agents = db.prepare(`
    SELECT a.id, a.name, a.watch_services, m.services_status
    FROM agents a
    LEFT JOIN (
      SELECT agent_id, services_status
      FROM metrics
      WHERE id IN (SELECT MAX(id) FROM metrics GROUP BY agent_id)
    ) m ON m.agent_id = a.id
  `).all() as { id: string; name: string; watch_services: string | null; services_status: string | null }[];

  const now = Date.now();

  for (const agent of agents) {
    // Skip offline agents — the VPS-down alert covers those
    if (!agentManager.isOnline(agent.id)) continue;

    let watched: string[] = [];
    try {
      const parsed = JSON.parse(agent.watch_services || '[]');
      if (Array.isArray(parsed)) watched = parsed;
    } catch {}
    if (watched.length === 0) continue;

    const statusMap: Record<string, boolean> = {};
    try {
      const parsed = JSON.parse(agent.services_status || '[]');
      if (Array.isArray(parsed)) for (const s of parsed) if (s?.name) statusMap[s.name] = !!s.active;
    } catch {}

    for (const svc of watched) {
      const key = `${agent.id}:${svc}`;
      const active = statusMap[svc];
      if (active === undefined) continue; // heartbeat doesn't report it yet — unknown, don't alert

      const state = svcStates.get(key);

      if (active) {
        if (state?.alerted) {
          const durSec = Math.floor((now - state.downSince) / 1000);
          const durStr = durSec >= 3600
            ? `${Math.floor(durSec / 3600)}h ${Math.floor((durSec % 3600) / 60)}m`
            : durSec >= 60 ? `${Math.floor(durSec / 60)}m ${durSec % 60}s` : `${durSec}s`;
          sendAlertToAll(
            `✅ *Servicio Recuperado*\n` +
            `━━━━━━━━━━━━━━━━━━━\n` +
            `📛 *${svc}*\n` +
            `🖥️ VPS: ${agent.name || agent.id}\n` +
            `⏱️ Estuvo caído: ${durStr}`
          ).catch(() => {});
        }
        svcStates.delete(key);
      } else {
        if (!state) {
          svcStates.set(key, { downSince: now, alerted: false });
        } else if (!state.alerted && now - state.downSince >= GRACE_MS) {
          state.alerted = true;
          const mins = Math.max(Math.round((now - state.downSince) / 60000), 1);
          sendAlertToAll(
            `🚨 *Servicio Caído*\n` +
            `━━━━━━━━━━━━━━━━━━━\n` +
            `📛 *${svc}*\n` +
            `🖥️ VPS: ${agent.name || agent.id}\n` +
            `⏱️ Sin responder desde hace ~${mins} min\n\n` +
            `_Te avisaré cuando se recupere._`
          ).catch(() => {});
        }
      }
    }
  }
}
