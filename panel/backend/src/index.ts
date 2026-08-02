import 'dotenv/config';

// Log unhandled rejections — don't silently swallow
process.on('unhandledRejection', (err) => {
  console.error('[process] Unhandled rejection:', err);
});

// Uncaught exceptions = unrecoverable. Log and exit so the process manager restarts.
process.on('uncaughtException', (err) => {
  console.error('[process] FATAL — uncaught exception:', err);
  console.error('[process] Exiting to prevent silent broken state.');
  process.exit(1);
});

import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { createServer } from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { config } from './config.js';
import { initDb, getDb } from './db/index.js';
import { setupWebSocket } from './ws/handler.js';
import agentsRouter from './api/agents.js';
import commandsRouter from './api/commands.js';
import metricsRouter from './api/metrics.js';
import authRoutes from './auth/routes.js';
import verifyRouter from './api/verify.js';
import sshLogsRouter from './api/ssh-logs.js';
import xrayRoutes from './api/xray.js';
import firewallRoutes from './api/firewall.js';
import installRoutes from './api/install.js';
import logsRouter from './api/logs.js';
import servicesRouter from './api/services.js';
import tasksRouter from './api/tasks.js';
import monitorRouter from './api/monitor.js';
import serviceManagerRouter from './api/service-manager.js';
import settingsRouter from './api/settings.js';
import { authenticateToken } from './auth/middleware.js';
import { checkAgentAlerts, checkWatchedServiceAlerts } from './services/alert.js';
import { startBot } from './services/telegram-bot.js';
import { startScheduler } from './scheduler.js';
import { startMonitorScheduler } from './services/monitor-scheduler.js';

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws:; frame-ancestors 'none'");
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Init DB first
const db = initDb();

// Bootstrap admin password: load stored hash, or create one on first run.
// No plaintext password ever lives in code.
try {
  const storedPass = db.prepare("SELECT value FROM config WHERE key = 'admin_password_hash'").get() as { value: string } | undefined;
  if (storedPass?.value) {
    process.env.ADMIN_PASSWORD_HASH = storedPass.value;
    console.log('[auth] Loaded stored password hash from DB');
  } else {
    // First run: hash the configured ADMIN_PASSWORD, or generate a random one.
    const bcryptMod = (await import('bcryptjs')).default;
    const cryptoMod = await import('node:crypto');
    let initial = process.env.ADMIN_PASSWORD;
    let generated = false;
    if (!initial) {
      initial = cryptoMod.randomBytes(9).toString('base64url');
      generated = true;
    }
    const hash = bcryptMod.hashSync(initial, 10);
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('admin_password_hash', ?, datetime('now'))").run(hash);
    process.env.ADMIN_PASSWORD_HASH = hash;
    if (generated) {
      console.warn('╔══════════════════════════════════════════════════════════╗');
      console.warn('║ [auth] No admin password set — generated a random one:     ║');
      console.warn(`║        ${initial}`);
      console.warn('║ Change it after first login (Settings).                    ║');
      console.warn('╚══════════════════════════════════════════════════════════╝');
    } else {
      console.log('[auth] Initialized admin password hash from ADMIN_PASSWORD env');
    }
  }
  // Never keep the plaintext password lingering in the environment.
  delete process.env.ADMIN_PASSWORD;
} catch (e) {
  console.error('[auth] Password bootstrap failed:', e);
}

// One-time migration: encrypt any legacy plaintext agent tokens at rest.
try {
  const { encryptToken } = await import('./auth/token-crypto.js');
  const rows = db.prepare("SELECT id, token FROM agents WHERE token != '' AND token NOT LIKE 'enc:v1:%'").all() as { id: string; token: string }[];
  if (rows.length > 0) {
    const upd = db.prepare('UPDATE agents SET token = ? WHERE id = ?');
    for (const r of rows) upd.run(encryptToken(r.token), r.id);
    console.log(`[migrate] Encrypted ${rows.length} legacy agent token(s) at rest`);
  }
} catch (e) {
  console.error('[migrate] agent token encryption migration failed:', e);
}

// Rutas públicas
app.use('/api/auth', authRoutes);
app.use('/api/auth', verifyRouter);
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
// Public download endpoint (no auth needed for agent install)
const __ROOT = import.meta.dirname!;
const RELEASES_DIR = path.resolve(__ROOT, '../releases');
const ARCH_MAP: Record<string, string> = {
  x86_64: 'linux-amd64', amd64: 'linux-amd64',
  aarch64: 'linux-arm64', arm64: 'linux-arm64',
};

const PANEL_VERSION = process.env.PANEL_VERSION || '0.1.0';
app.get('/api/agents/download', (req, res) => {
  const archRaw = req.query.arch as string | undefined;
  const arch = archRaw ? ARCH_MAP[archRaw] : undefined;
  const filename = arch ? `vpsguard-agent-${arch}` : 'vpsguard-agent';
  const p = path.join(RELEASES_DIR, filename);
  if (fs.existsSync(p)) {
    res.download(p, 'vpsguard-agent');
  } else {
    res.status(404).json({ error: `No agent binary for arch=${archRaw || 'default'}. Upload one in Settings > Releases.` });
  }
});

// Agent update check — returns update info if newer version exists
app.get('/api/agents/update-check', (req, res) => {
  const agentVersion = req.query.version as string || '0.0.0';
  const archRaw = req.query.arch as string | undefined;
  const arch = archRaw ? ARCH_MAP[archRaw] : 'linux-amd64';
  const latestFile = path.join(RELEASES_DIR, `vpsguard-agent-${arch}`);
  if (!fs.existsSync(latestFile)) {
    return res.json({ update_available: false, current_version: agentVersion, latest_version: PANEL_VERSION });
  }
  const needsUpdate = agentVersion !== PANEL_VERSION;
  res.json({
    update_available: needsUpdate,
    current_version: agentVersion,
    latest_version: PANEL_VERSION,
    download_url: `/api/agents/download?arch=${archRaw || 'amd64'}`,
  });
});

// Rutas protegidas
app.use('/api/agents', authenticateToken, agentsRouter);
app.use('/api/agents', authenticateToken, commandsRouter);
app.use('/api/agents', authenticateToken, metricsRouter);
app.use('/api/agents', authenticateToken, xrayRoutes);
app.use('/api/agents', authenticateToken, firewallRoutes);
app.use('/api/agents', authenticateToken, servicesRouter);
app.use('/api/agents', authenticateToken, installRoutes);
app.use('/api/commands', authenticateToken, commandsRouter);
app.use('/api/ssh-logs', authenticateToken, sshLogsRouter);
app.use('/api/logs', authenticateToken, logsRouter);
app.use('/api/tasks', authenticateToken, tasksRouter);
app.use('/api/monitor', authenticateToken, monitorRouter);
app.use('/api/managed-services', authenticateToken, serviceManagerRouter);
app.use('/api/settings', authenticateToken, settingsRouter);
app.get('/api/versions', authenticateToken, (_req, res) => {
  const versionsPath = path.resolve(import.meta.dirname!, '../../versions.json');
  if (!fs.existsSync(versionsPath)) return res.json([]);
  const data = JSON.parse(fs.readFileSync(versionsPath, 'utf-8'));
  res.json(data);
});

// Public routes (no auth)
app.get('/install.sh', (_req, res) => {
  const installPath = path.resolve(import.meta.dirname!, '../install.sh');
  if (fs.existsSync(installPath)) res.sendFile(installPath);
  else res.status(404).json({ error: 'install.sh not found' });
});

// Serve built frontend (SPA)
const FRONTEND_DIST = path.resolve(import.meta.dirname!, '../../frontend/dist');
if (fs.existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST));
  app.get('*', (_req, res) => {
    const index = path.join(FRONTEND_DIST, 'index.html');
    if (fs.existsSync(index)) res.sendFile(index);
    else res.status(404).json({ error: 'Frontend not built. Run: cd frontend && npm run build' });
  });
  console.log(`[static] Serving frontend from ${FRONTEND_DIST}`);
} else {
  console.log(`[static] Frontend dist not found at ${FRONTEND_DIST} — API only`);
}

const server = createServer(app);

setupWebSocket(server);
startBot();

setInterval(checkAgentAlerts, 30000);
setInterval(checkWatchedServiceAlerts, 15000);
startScheduler();
startMonitorScheduler();

server.listen(config.port, () => {
  console.log(`VPSGuard Panel running on port ${config.port}`);
  console.log(`WS: ws://localhost:${config.port}/ws/agent`);
  console.log(`API: http://localhost:${config.port}/api`);
});
