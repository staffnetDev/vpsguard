import { getDb } from '../db/index.js';
import { agentManager } from './agent-manager.js';
import { dispatchCommand } from './command-exec.js';

/* ─── Types ─────────────────────────────────────────────────────────────── */

type BotState =
  | 'main_menu'
  | 'agent_action'
  | 'awaiting_agent_action'
  | 'agent_services'
  | 'awaiting_service_action'
  | 'confirm_restart';

const userStates = new Map<number, BotState>();
const userData = new Map<number, any>();

/* ─── Config (from DB) ──────────────────────────────────────────────────── */

function getToken(): string {
  const db = getDb();
  const row = db.prepare("SELECT value FROM config WHERE key = 'telegram_bot_token'").get() as
    | { value: string }
    | undefined;
  return row?.value || '';
}

function getChatIds(): number[] {
  const db = getDb();
  const row = db.prepare("SELECT value FROM config WHERE key = 'telegram_chat_ids'").get() as
    | { value: string }
    | undefined;
  if (row?.value) {
    // /start stores a JSON array: "[111,222]"
    try {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed)) {
        const ids = parsed.map(Number).filter((n) => !isNaN(n));
        if (ids.length > 0) return ids;
      }
    } catch {}
    const n = parseInt(row.value);
    if (!isNaN(n)) return [n];
  }
  // fallback to single chat_id
  const single = db.prepare("SELECT value FROM config WHERE key = 'telegram_chat_id'").get() as
    | { value: string }
    | undefined;
  const n = single?.value ? parseInt(single.value) : NaN;
  return isNaN(n) ? [] : [n];
}

/* ─── Telegram API helpers ──────────────────────────────────────────────── */

const TG_API = 'https://api.telegram.org';

async function tgCall(method: string, body: Record<string, unknown>): Promise<any> {
  const token = getToken();
  if (!token) return null;
  try {
    const res = await fetch(`${TG_API}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return null;
  }
}

async function sendMsg(chatId: number, text: string, keyboard?: any) {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: 'Markdown',
  };
  if (keyboard) payload.reply_markup = JSON.stringify(keyboard);
  return tgCall('sendMessage', payload);
}

async function editMsg(chatId: number, msgId: number, text: string, keyboard?: any) {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    message_id: msgId,
    text,
    parse_mode: 'Markdown',
  };
  if (keyboard) payload.reply_markup = JSON.stringify(keyboard);
  return tgCall('editMessageText', payload);
}

async function answerCb(cbId: string, text?: string) {
  return tgCall('answerCallbackQuery', {
    callback_query_id: cbId,
    text: text || '',
    show_alert: false,
  });
}

/* ─── Keyboard builders ─────────────────────────────────────────────────── */

function mainKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '🖥️ Estado General', callback_data: 'status' }],
      [
        { text: '🔄 Acciones VPS', callback_data: 'actions' },
        { text: '⚙️ Servicios', callback_data: 'services' },
      ],
      [{ text: '📋 Resumen Completo', callback_data: 'summary' }],
    ],
  };
}

function backBtn() {
  return {
    inline_keyboard: [[{ text: '🔙 Volver', callback_data: 'menu' }]],
  };
}

/* ─── Data queries ──────────────────────────────────────────────────────── */

interface AgentRow {
  id: string;
  name: string;
  status: string;
  cpu: number | null;
  ram_used: number | null;
  ram_total: number | null;
  disk_used: number | null;
  disk_total: number | null;
  uptime_seconds: number | null;
  last_heartbeat: string | null;
  services_status: string | null;
  watch_services: string | null;
}

function getAgents(): AgentRow[] {
  const db = getDb();
  // agents table doesn't have cpu/ram/disk — join latest metric per agent
  return db.prepare(`
    SELECT a.id, a.name, a.status, a.last_heartbeat, a.watch_services,
           m.cpu, m.ram_used, m.ram_total, m.disk_used, m.disk_total,
           m.uptime_seconds, m.services_status
    FROM agents a
    LEFT JOIN (
      SELECT agent_id, cpu, ram_used, ram_total, disk_used, disk_total,
             uptime_seconds, services_status,
             ROW_NUMBER() OVER (PARTITION BY agent_id ORDER BY collected_at DESC) AS rn
      FROM metrics
    ) m ON m.agent_id = a.id AND m.rn = 1
    ORDER BY a.name
  `).all() as AgentRow[];
}

function getServiceStatus(servicesStatusJson: string | null, watchServicesJson?: string | null): string {
  let statusMap: Record<string, boolean> = {};
  try {
    const parsed = JSON.parse(servicesStatusJson || '[]');
    if (Array.isArray(parsed)) for (const s of parsed) if (s?.name) statusMap[s.name] = !!s.active;
  } catch {}

  // Prefer the panel's watch list — same services the dashboard shows
  let watched: string[] = [];
  try {
    const parsed = JSON.parse(watchServicesJson || '[]');
    if (Array.isArray(parsed)) watched = parsed;
  } catch {}

  const names = watched.length > 0 ? watched : Object.keys(statusMap).slice(0, 6);
  if (names.length === 0) return '—';
  return names
    .map((name) => {
      const active = statusMap[name];
      return `${name}:${active === true ? '✅' : active === false ? '❌' : '❓'}`;
    })
    .join(' · ');
}

function formatUptime(seconds: number | null): string {
  if (!seconds) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${d}d ${h}h ${m}m`;
}

/* ─── Message builders ──────────────────────────────────────────────────── */

function buildGeneralStatus(): string {
  const agents = getAgents();
  const online = agents.filter((a) => agentManager.isOnline(a.id));
  const offline = agents.filter((a) => !agentManager.isOnline(a.id));
  const db = getDb();
  const attacks = db.prepare(
    "SELECT COUNT(*) as cnt FROM ssh_logs WHERE last_seen > datetime('now', '-24 hours')",
  ).get() as { cnt: number } | undefined;

  let msg = '📊 *Estado General VPSGuard*\n';
  msg += `━━━━━━━━━━━━━━━━━━━\n\n`;
  msg += `🟢 *Online:* ${online.length}  🔴 *Offline:* ${offline.length}\n`;
  msg += `🛡️ *Ataques SSH (24h):* ${attacks?.cnt || 0}\n\n`;

  for (const a of agents) {
    const isOnline = agentManager.isOnline(a.id);
    const icon = isOnline ? '🟢' : '🔴';
    const cpu = a.cpu != null ? `${a.cpu.toFixed(1)}%` : '—';
    const ramPct =
      a.ram_total ? `${((a.ram_used ?? 0) / a.ram_total * 100).toFixed(0)}%` : '—';
    const diskPct =
      a.disk_total ? `${((a.disk_used ?? 0) / a.disk_total * 100).toFixed(0)}%` : '—';
    msg += `${icon} *${a.name || a.id}*\n`;
    msg += `   ├ CPU: ${cpu}  RAM: ${ramPct}  DISCO: ${diskPct}\n`;
    if (isOnline) {
      msg += `   └ 🕐 ${formatUptime(a.uptime_seconds)}\n`;
    }
    msg += '\n';
  }

  msg += `_Última actualización: ${new Date().toLocaleString()}_`;
  return msg;
}

function buildSummary(): string {
  const agents = getAgents();
  const db = getDb();
  const attacks = db.prepare(
    "SELECT COUNT(*) as cnt FROM ssh_logs WHERE last_seen > datetime('now', '-24 hours')",
  ).get() as { cnt: number } | undefined;

  let msg = '📋 *Resumen Completo VPSGuard*\n';
  msg += `━━━━━━━━━━━━━━━━━━━\n\n`;

  for (const a of agents) {
    const isOnline = agentManager.isOnline(a.id);
    const icon = isOnline ? '🟢' : '🔴';
    const lastHb = a.last_heartbeat
      ? new Date(a.last_heartbeat + 'Z').toLocaleString()
      : '—';
    const cpu = a.cpu != null ? `${a.cpu.toFixed(1)}%` : '—';
    const ramStr =
      a.ram_total != null
        ? `${((a.ram_used ?? 0) / 1073741824).toFixed(1)}/${(a.ram_total / 1073741824).toFixed(1)} GB`
        : '—';
    const diskStr =
      a.disk_total != null
        ? `${((a.disk_used ?? 0) / 1073741824).toFixed(1)}/${(a.disk_total / 1073741824).toFixed(1)} GB`
        : '—';
    const svcs = getServiceStatus(a.services_status, a.watch_services);

    msg += `${icon} *${a.name || a.id}*\n`;
    msg += `   ├ CPU: ${cpu}  RAM: ${ramStr}\n`;
    msg += `   ├ Disco: ${diskStr}\n`;
    msg += `   ├ Uptime: ${formatUptime(a.uptime_seconds)}\n`;
    msg += `   ├ Servicios: ${svcs}\n`;
    msg += `   └ Heartbeat: ${lastHb}\n\n`;
  }

  msg += `🛡️ *Ataques SSH (24h):* ${attacks?.cnt || 0}\n`;
  msg += `_Generado: ${new Date().toLocaleString()}_`;
  return msg;
}

/* ─── Action handlers ───────────────────────────────────────────────────── */

async function sendAgentList(chatId: number, mode: 'action' | 'service') {
  const agents = getAgents();
  const online = agents.filter((a) => agentManager.isOnline(a.id));
  if (online.length === 0) {
    await sendMsg(chatId, '❌ No hay VPS online en este momento.', backBtn());
    return;
  }

  const keyboard = {
    inline_keyboard: online.map((a) => [
      { text: `${agentManager.isOnline(a.id) ? '🟢' : '🔴'} ${a.name || a.id}`, callback_data: `${mode}:${a.id}` },
    ]),
  };
  keyboard.inline_keyboard.push([{ text: '🔙 Volver', callback_data: 'menu' }]);
  userStates.set(chatId, mode === 'action' ? 'agent_action' : 'agent_services');
  await sendMsg(
    chatId,
    mode === 'action'
      ? '🔄 *Selecciona un VPS para accionar:*'
      : '⚙️ *Selecciona un VPS para gestionar sus servicios:*',
    keyboard,
  );
}

async function showAgentActions(chatId: number, agentId: string, msgId?: number) {
  const agent = getAgents().find((a) => a.id === agentId);
  if (!agent) {
    await sendMsg(chatId, '❌ VPS no encontrado.', backBtn());
    return;
  }
  const isOnline = agentManager.isOnline(agentId);
  const icon = isOnline ? '🟢' : '🔴';

  const keyboard = {
    inline_keyboard: [
      [{ text: '🔄 Reiniciar VPS', callback_data: `confirm_restart:${agentId}` }],
      [{ text: '📊 Ver estado', callback_data: `view_agent:${agentId}` }],
      [{ text: '🔙 Volver', callback_data: 'actions' }],
    ],
  };

  const text = `🔄 *Acciones - ${icon} ${agent.name || agentId}*\n${isOnline ? 'Online' : 'Offline'}\n\nSelecciona una acción:`;

  if (msgId) {
    await editMsg(chatId, msgId, text, keyboard);
  } else {
    await sendMsg(chatId, text, keyboard);
  }
}

async function fetchServiceStatus(agentId: string): Promise<Record<string, boolean> | null> {
  const result = dispatchCommand(agentId, 'service:list');
  if (!result) return null;

  const db = getDb();
  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 600));
    const row = db.prepare(
      "SELECT status, output FROM command_logs WHERE id = ?"
    ).get(result.commandId) as { status: string; output: string } | undefined;
    if (row && (row.status === 'completed' || row.status === 'failed')) {
      if (row.status === 'failed' || !row.output) return null;
      try {
        const parsed = JSON.parse(row.output);
        if (!Array.isArray(parsed)) return null;
        const map: Record<string, boolean> = {};
        for (const s of parsed) if (s.name) map[s.name] = !!s.active;
        return map;
      } catch { return null; }
    }
  }
  return null;
}

async function showServiceList(chatId: number, agentId: string) {
  const agent = getAgents().find((a) => a.id === agentId);
  if (!agent) {
    await sendMsg(chatId, '❌ VPS no encontrado.', backBtn());
    return;
  }

  let watchedNames: string[] = [];
  try {
    const parsed = JSON.parse(agent.watch_services || '[]');
    if (Array.isArray(parsed)) watchedNames = parsed;
  } catch {}

  let statusMap: Record<string, boolean> | null = null;

  if (agentManager.isOnline(agentId)) {
    statusMap = await fetchServiceStatus(agentId);
  }

  if (!statusMap) {
    statusMap = {};
    try {
      const parsed = JSON.parse(agent.services_status || '[]');
      if (Array.isArray(parsed)) {
        for (const s of parsed) statusMap[s.name] = s.active;
      }
    } catch {}
  }

  let services: { name: string; active: boolean | null; label: string }[] = [];

  if (watchedNames.length > 0) {
    services = watchedNames.map((name) => ({
      name,
      active: statusMap[name] ?? null,
      label: name,
    }));
  } else {
    for (const [name, active] of Object.entries(statusMap)) {
      services.push({ name, active, label: name });
    }
  }

  if (!services || services.length === 0) {
    await sendMsg(chatId, `⚠️ No hay servicios configurados para *${agent.name || agentId}*.\n\nAgrega servicios desde el panel VPSGuard en la sección Watch del dashboard.`, backBtn());
    return;
  }

  const keyboard = {
    inline_keyboard: services.map((s) => [
      {
        text: `${s.active === true ? '✅' : s.active === false ? '❌' : '❓'} ${s.label}`,
        callback_data: `svc_action:${agentId}:${s.name}`,
      },
    ]),
  };
  keyboard.inline_keyboard.push([{ text: '🔙 Volver', callback_data: 'services' }]);

  userStates.set(chatId, 'awaiting_service_action');
  userData.set(chatId, { agentId });
  await sendMsg(chatId, `⚙️ *Servicios monitoreados en ${agent.name || agentId}*\nSelecciona un servicio para accionar:`, keyboard);
}

async function showServiceActions(chatId: number, agentId: string, svcName: string, msgId?: number) {
  const keyboard = {
    inline_keyboard: [
      [{ text: '▶️ Start', callback_data: `svc_do:${agentId}:${svcName}:start` }],
      [{ text: '⏹️ Stop', callback_data: `svc_do:${agentId}:${svcName}:stop` }],
      [{ text: '🔄 Restart', callback_data: `svc_do:${agentId}:${svcName}:restart` }],
      [{ text: '🔙 Volver', callback_data: `svc_back:${agentId}` }],
    ],
  };

  const text = `⚙️ *${svcName}* en *${agentId}*\n\nSelecciona una acción:`;

  if (msgId) {
    await editMsg(chatId, msgId, text, keyboard);
  } else {
    await sendMsg(chatId, text, keyboard);
  }
}

async function confirmRestart(chatId: number, agentId: string) {
  const agent = getAgents().find((a) => a.id === agentId);
  const name = agent?.name || agentId;
  const keyboard = {
    inline_keyboard: [
      [{ text: '✅ Sí, reiniciar', callback_data: `do_restart:${agentId}` }],
      [{ text: '❌ Cancelar', callback_data: `actions` }],
    ],
  };
  userStates.set(chatId, 'confirm_restart');
  userData.set(chatId, { agentId });
  await sendMsg(chatId, `⚠️ *¿Estás seguro de reiniciar ${name}?*\n\nEl VPS se reiniciará y quedará offline unos instantes.`, keyboard);
}

async function viewAgentStatus(chatId: number, agentId: string) {
  const agents = getAgents();
  const a = agents.find((x) => x.id === agentId);
  if (!a) {
    await sendMsg(chatId, '❌ VPS no encontrado.', backBtn());
    return;
  }
  const isOnline = agentManager.isOnline(agentId);
  const icon = isOnline ? '🟢' : '🔴';
  const cpu = a.cpu != null ? `${a.cpu.toFixed(1)}%` : '—';
  const ramStr =
    a.ram_total != null
      ? `${((a.ram_used ?? 0) / 1073741824).toFixed(1)}/${(a.ram_total / 1073741824).toFixed(1)} GB (${((a.ram_used ?? 0) / a.ram_total * 100).toFixed(0)}%)`
      : '—';
  const diskStr =
    a.disk_total != null
      ? `${((a.disk_used ?? 0) / 1073741824).toFixed(1)}/${(a.disk_total / 1073741824).toFixed(1)} GB (${((a.disk_used ?? 0) / a.disk_total * 100).toFixed(0)}%)`
      : '—';
  const uptime = formatUptime(a.uptime_seconds);
  const svcs = getServiceStatus(a.services_status, a.watch_services);
  const hb = a.last_heartbeat ? new Date(a.last_heartbeat + 'Z').toLocaleString() : '—';

  let msg = `${icon} *${a.name || a.id}*\n`;
  msg += `━━━━━━━━━━━━━━━━━━━\n\n`;
  msg += `📡 *Estado:* ${isOnline ? 'Online' : 'Offline'}\n`;
  msg += `🕐 *Uptime:* ${uptime}\n`;
  msg += `💻 *CPU:* ${cpu}\n`;
  msg += `🧠 *RAM:* ${ramStr}\n`;
  msg += `💾 *Disco:* ${diskStr}\n`;
  msg += `⚙️ *Servicios:* ${svcs}\n`;
  msg += `🕒 *Heartbeat:* ${hb}\n`;

  await sendMsg(chatId, msg, backBtn());
}

/* ─── Callback dispatcher ────────────────────────────────────────────────── */

async function handleCallback(cb: any) {
  if (!cb.message) {
    console.error('[telegram-bot] callback without message (deleted?):', cb.id);
    return;
  }
  const chatId = cb.message.chat.id;
  const msgId = cb.message.message_id;
  const data: string = cb.data || '';
  const cbId = cb.id;

  // Always answer callback quickly
  await answerCb(cbId);

  // ── Main navigation ──
  if (data === 'menu') {
    userStates.set(chatId, 'main_menu');
    await editMsg(chatId, msgId, '📊 *Panel de Control VPSGuard*\n\nSelecciona una opción:', mainKeyboard());
    return;
  }

  if (data === 'status') {
    userStates.set(chatId, 'main_menu');
    const msg = buildGeneralStatus();
    await editMsg(chatId, msgId, msg, mainKeyboard());
    return;
  }

  if (data === 'summary') {
    userStates.set(chatId, 'main_menu');
    const msg = buildSummary();
    // Summary can be long — send as new message instead of edit
    await sendMsg(chatId, msg, mainKeyboard());
    return;
  }

  if (data === 'actions') {
    userStates.set(chatId, 'main_menu');
    await sendAgentList(chatId, 'action');
    return;
  }

  if (data === 'services') {
    userStates.set(chatId, 'main_menu');
    await sendAgentList(chatId, 'service');
    return;
  }

  // ── Agent selected for action ──
  const actionMatch = data.match(/^action:(.+)$/);
  if (actionMatch) {
    userData.set(chatId, { agentId: actionMatch[1] });
    await showAgentActions(chatId, actionMatch[1]);
    return;
  }

  // ── Agent selected for service ──
  const svcMatch = data.match(/^service:(.+)$/);
  if (svcMatch) {
    await showServiceList(chatId, svcMatch[1]);
    return;
  }

  // ── Service selected (show service actions) ──
  const svcActionMatch = data.match(/^svc_action:(.+):(.+)$/);
  if (svcActionMatch) {
    await showServiceActions(chatId, svcActionMatch[1], svcActionMatch[2]);
    return;
  }

  // ── Execute service action ──
  const svcDoMatch = data.match(/^svc_do:(.+):(.+):(.+)$/);
  if (svcDoMatch) {
    const [, agentId, svcName, action] = svcDoMatch;
    dispatchCommand(agentId, `service:${action} ${svcName}`);
    await editMsg(chatId, msgId, `⚙️ *${svcName}* → *${action}* enviado a *${agentId}*.\n\n_El comando se está ejecutando en el agente._`, backBtn());
    return;
  }

  // ── Back to service list ──
  const svcBackMatch = data.match(/^svc_back:(.+)$/);
  if (svcBackMatch) {
    await showServiceList(chatId, svcBackMatch[1]);
    return;
  }

  // ── Confirm restart ──
  const confirmMatch = data.match(/^confirm_restart:(.+)$/);
  if (confirmMatch) {
    await confirmRestart(chatId, confirmMatch[1]);
    return;
  }

  // ── Execute restart ──
  const doRestartMatch = data.match(/^do_restart:(.+)$/);
  if (doRestartMatch) {
    const agentId = doRestartMatch[1];
    dispatchCommand(agentId, 'exec:shutdown -r +1 "Reinicio solicitado por Telegram"');
    await editMsg(chatId, msgId, `🔄 *Reinicio programado para ${agentId}*\n\nEl VPS se reiniciará en 1 minuto.`, backBtn());
    userStates.set(chatId, 'main_menu');
    return;
  }

  // ── View single agent status ──
  const viewMatch = data.match(/^view_agent:(.+)$/);
  if (viewMatch) {
    await viewAgentStatus(chatId, viewMatch[1]);
    return;
  }
}

/* ─── Message handler (non-callback) ─────────────────────────────────────── */

async function handleMessage(msg: any) {
  const chatId = msg.chat.id;
  const text: string = (msg.text || '').trim();

  // /start command
  if (text === '/start') {
    // Register this chat as authorized
    const db = getDb();
    const existing = db
      .prepare("SELECT value FROM config WHERE key = 'telegram_chat_ids'")
      .get() as { value: string } | undefined;
    const ids: number[] = existing ? JSON.parse(existing.value) : [];
    if (!ids.includes(chatId)) {
      ids.push(chatId);
      db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('telegram_chat_ids', ?, datetime('now'))")
        .run(JSON.stringify(ids));
    }

    userStates.set(chatId, 'main_menu');
    await sendMsg(
      chatId,
      `🤖 *Bienvenido a VPSGuard Bot*\n\nControla tus servidores desde Telegram.\n\nSelecciona una opción:`,
      mainKeyboard(),
    );
    return;
  }

  // /status command
  if (text === '/status') {
    const msg = buildGeneralStatus();
    await sendMsg(chatId, msg, mainKeyboard());
    return;
  }

  // /summary command
  if (text === '/summary') {
    const msg = buildSummary();
    await sendMsg(chatId, msg, mainKeyboard());
    return;
  }

  // Unknown command
  if (text.startsWith('/')) {
    await sendMsg(
      chatId,
      '❓ Comando no reconocido. Usa /start para ver el menú, /status para estado general, /summary para resumen completo.',
    );
    return;
  }
}

/* ─── Polling loop ───────────────────────────────────────────────────────── */

let polling = false;
let offset = 0;

export function startBot() {
  if (polling) return;

  const initialToken = getToken();
  if (!initialToken) {
    console.log('[telegram-bot] No token configured — bot disabled. Configure it in Settings > Telegram to enable.');
    return;
  }

  polling = true;
  offset = 0;

  console.log('[telegram-bot] Starting poll loop...');

  (async function pollLoop() {
    while (polling) {
      try {
        const token = getToken();
        if (!token) {
          console.log('[telegram-bot] Token removed — stopping bot.');
          polling = false;
          break;
        }

        const params = new URLSearchParams({
          offset: String(offset),
          timeout: '30',
          allowed_updates: JSON.stringify(['message', 'callback_query']),
        });

        const res = await fetch(`${TG_API}/bot${token}/getUpdates?${params}`);
        const data: any = await res.json();

        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            offset = update.update_id + 1;

            if (update.callback_query) {
              await handleCallback(update.callback_query).catch((e) =>
                console.error('[telegram-bot] callback error:', e),
              );
            } else if (update.message) {
              await handleMessage(update.message).catch((e) =>
                console.error('[telegram-bot] message error:', e),
              );
            }
          }
        } else if (data.error_code === 401 || data.error_code === 404) {
          console.error('[telegram-bot] Invalid token:', data.description);
          await new Promise((r) => setTimeout(r, 15000));
        }
      } catch (err) {
        console.error('[telegram-bot] poll error:', err);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    console.log('[telegram-bot] Poll loop stopped.');
  })();
}

export function stopBot() {
  polling = false;
}

/* ─── Alert helper (replaces old sendAlert) ──────────────────────────────── */

export async function sendAlertToAll(message: string) {
  const ids = getChatIds();
  if (ids.length === 0) return;
  for (const chatId of ids) {
    await sendMsg(chatId, message).catch(() => {});
  }
}
