import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { generateSecret, verify, generateURI } from 'otplib';
import QRCode from 'qrcode';
import { getDb } from '../db/index.js';
import { sendAlertToAll } from '../services/telegram-bot.js';
import { generateToken, generateTempToken, verifyTempToken, authenticateToken, AuthRequest } from './middleware.js';

const router = Router();

const ADMIN_USER = process.env.ADMIN_USER || 'admin';

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  message: { error: 'Too many attempts. Try again in 60 seconds.' },
  standardHeaders: true,
  legacyHeaders: false,
});

function verifyPassword(plain: string): boolean {
  const hash = process.env.ADMIN_PASSWORD_HASH;
  if (!hash) return false;
  return bcrypt.compareSync(plain, hash);
}

function getTOTPSecret(): string | null {
  try {
    const db = getDb();
    const row = db.prepare("SELECT value FROM config WHERE key = 'totp_secret'").get() as { value: string } | undefined;
    return row?.value || null;
  } catch { return null; }
}

function is2FAEnabled(): boolean {
  return !!getTOTPSecret();
}

function isDefaultPassword(): boolean {
  return !process.env.ADMIN_PASSWORD_HASH;
}

function setTokenCookie(res: any, token: string) {
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 24 * 60 * 60 * 1000,
    path: '/',
  });
}

router.post('/login', loginLimiter, async (req, res) => {
  const { username, password, totp_code } = req.body as { username?: string; password?: string; totp_code?: string };
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }
  if (username !== ADMIN_USER || !verifyPassword(password)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const totpSecret = getTOTPSecret();
  if (totpSecret) {
    if (!totp_code) {
      const tempToken = generateTempToken(username);
      return res.json({ require_2fa: true, temp_token: tempToken, must_change_password: isDefaultPassword() });
    }
    const totpResult = await verify({ token: totp_code, secret: totpSecret });
    if (!totpResult.valid) {
      return res.status(401).json({ error: 'Invalid 2FA code' });
    }
  }

  const token = generateToken(username);
  setTokenCookie(res, token);
  res.json({ token, user: username, totp_enabled: !!totpSecret, must_change_password: isDefaultPassword() });
});

router.post('/logout', (_req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
  res.json({ success: true });
});

router.get('/me', authenticateToken, (req: AuthRequest, res) => {
  res.json({
    user: ADMIN_USER,
    password_configured: !!process.env.ADMIN_PASSWORD_HASH,
    totp_enabled: is2FAEnabled(),
    must_change_password: !process.env.ADMIN_PASSWORD_HASH,
  });
});

router.post('/change-password', authenticateToken, (req: AuthRequest, res) => {
  const { current_password, new_password } = req.body as { current_password?: string; new_password?: string };

  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'current_password and new_password required' });
  }
  if (!verifyPassword(current_password)) {
    return res.status(403).json({ error: 'Current password is incorrect' });
  }
  if (new_password.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }
  if (new_password === current_password) {
    return res.status(400).json({ error: 'New password must be different from current' });
  }

  const db = getDb();
  const hash = bcrypt.hashSync(new_password, 10);
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES ('admin_password_hash', ?)").run(hash);
  process.env.ADMIN_PASSWORD_HASH = hash;

  res.json({ message: 'Password changed successfully' });
});

// 2FA Setup — generate secret and return QR code
router.post('/totp/setup', authenticateToken, async (_req: AuthRequest, res) => {
  try {
    const secret = generateSecret();
    const otpauth = generateURI({ label: ADMIN_USER, issuer: 'VPSGuard Panel', secret });
    const qrDataUrl = await QRCode.toDataURL(otpauth);
    res.json({ secret, qr_data_url: qrDataUrl });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 2FA Verify — verify code and save secret permanently
router.post('/totp/verify', authenticateToken, async (req: AuthRequest, res) => {
  const { secret, code } = req.body as { secret?: string; code?: string };
  if (!secret || !code) {
    return res.status(400).json({ error: 'secret and code required' });
  }
  const totpResult = await verify({ token: code, secret });
  if (!totpResult.valid) {
    return res.status(400).json({ error: 'Invalid code. Try again.' });
  }
  const db = getDb();
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES ('totp_secret', ?)").run(secret);
  res.json({ success: true, message: '2FA enabled' });
});

// Disable 2FA
router.post('/totp/disable', authenticateToken, async (req: AuthRequest, res) => {
  const { code } = req.body as { code?: string };
  const secret = getTOTPSecret();
  if (secret) {
    if (!code) {
      return res.status(400).json({ error: '2FA code required to disable' });
    }
    const totpResult = await verify({ token: code, secret });
    if (!totpResult.valid) {
      return res.status(400).json({ error: 'Invalid 2FA code' });
    }
  }
  const db = getDb();
  db.prepare("DELETE FROM config WHERE key = 'totp_secret'").run();
  res.json({ success: true, message: '2FA disabled' });
});

/* ─── Password recovery via Telegram ──────────────────────────────────────
 * One-time 6-digit code sent to the registered bot chats. Hash + expiry live
 * in the config table so a panel restart doesn't leak or lose state.
 */

const RECOVERY_TTL_MS = 10 * 60 * 1000;
const RECOVERY_MAX_ATTEMPTS = 5;

function telegramConfigured(): boolean {
  const db = getDb();
  const token = db.prepare("SELECT value FROM config WHERE key = 'telegram_bot_token'").get() as { value: string } | undefined;
  const chats = db.prepare("SELECT value FROM config WHERE key = 'telegram_chat_ids'").get() as { value: string } | undefined;
  const single = db.prepare("SELECT value FROM config WHERE key = 'telegram_chat_id'").get() as { value: string } | undefined;
  return !!token?.value && (!!chats?.value || !!single?.value);
}

const recoveryRequestLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 3,
  message: { error: 'Too many recovery requests. Try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const recoveryResetLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: { error: 'Too many attempts. Try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/recovery/request', recoveryRequestLimiter, async (_req, res) => {
  if (!telegramConfigured()) {
    // Same answer whether or not the bot exists — don't leak configuration
    return res.json({ message: 'If Telegram recovery is configured, a code has been sent to the bot.' });
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const db = getDb();
  db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('recovery_code_hash', ?, datetime('now'))")
    .run(bcrypt.hashSync(code, 10));
  db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('recovery_code_expires', ?, datetime('now'))")
    .run(String(Date.now() + RECOVERY_TTL_MS));
  db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('recovery_code_attempts', '0', datetime('now'))")
    .run();

  await sendAlertToAll(
    `🔐 *Recuperación de contraseña VPSGuard*\n` +
    `━━━━━━━━━━━━━━━━━━━\n` +
    `Código: \`${code}\`\n` +
    `⏱️ Expira en 10 minutos. Un solo uso.\n\n` +
    `⚠️ _Si NO solicitaste esto, alguien está intentando entrar a tu panel — ignora el código y revisa el acceso._`
  ).catch(() => {});

  res.json({ message: 'If Telegram recovery is configured, a code has been sent to the bot.' });
});

router.post('/recovery/reset', recoveryResetLimiter, (req, res) => {
  const { code, new_password } = req.body as { code?: string; new_password?: string };
  if (!code || !new_password) {
    return res.status(400).json({ error: 'code and new_password required' });
  }
  if (new_password.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }

  const db = getDb();
  const hashRow = db.prepare("SELECT value FROM config WHERE key = 'recovery_code_hash'").get() as { value: string } | undefined;
  const expRow = db.prepare("SELECT value FROM config WHERE key = 'recovery_code_expires'").get() as { value: string } | undefined;
  const attRow = db.prepare("SELECT value FROM config WHERE key = 'recovery_code_attempts'").get() as { value: string } | undefined;

  const clearRecovery = () => {
    db.prepare("DELETE FROM config WHERE key IN ('recovery_code_hash','recovery_code_expires','recovery_code_attempts')").run();
  };

  if (!hashRow?.value || !expRow?.value || Date.now() > parseInt(expRow.value)) {
    clearRecovery();
    return res.status(400).json({ error: 'Code expired or not requested. Request a new one.' });
  }

  const attempts = parseInt(attRow?.value || '0') + 1;
  if (attempts > RECOVERY_MAX_ATTEMPTS) {
    clearRecovery();
    sendAlertToAll('⚠️ *VPSGuard*: demasiados intentos fallidos de recuperación — código invalidado.').catch(() => {});
    return res.status(429).json({ error: 'Too many wrong attempts. Code invalidated — request a new one.' });
  }
  db.prepare("UPDATE config SET value = ? WHERE key = 'recovery_code_attempts'").run(String(attempts));

  if (!bcrypt.compareSync(code, hashRow.value)) {
    return res.status(401).json({ error: 'Invalid code' });
  }

  // Code OK — reset password (single-use) and notify
  clearRecovery();
  const newHash = bcrypt.hashSync(new_password, 10);
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES ('admin_password_hash', ?)").run(newHash);
  process.env.ADMIN_PASSWORD_HASH = newHash;

  sendAlertToAll('✅ *VPSGuard*: la contraseña del panel fue restablecida mediante el código de recuperación.').catch(() => {});
  res.json({ success: true, message: 'Password reset. You can now sign in.' });
});

const totpLoginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: 'Too many 2FA attempts. Try again in 60 seconds.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Verify temp token + 2FA code (for login flow)
router.post('/totp/verify-login', totpLoginLimiter, async (req, res) => {
  const { temp_token, code } = req.body as { temp_token?: string; code?: string };
  if (!temp_token || !code) {
    return res.status(400).json({ error: 'temp_token and code required' });
  }
  const payload = verifyTempToken(temp_token);
  if (!payload) {
    return res.status(401).json({ error: 'Invalid or expired temp token. Login again.' });
  }
  const secret = getTOTPSecret();
  if (!secret) {
    return res.status(400).json({ error: '2FA not enabled' });
  }
  const totpResult = await verify({ token: code, secret });
  if (!totpResult.valid) {
    return res.status(401).json({ error: 'Invalid 2FA code' });
  }
  const token = generateToken(payload.userId);
  setTokenCookie(res, token);
  res.json({ token, user: payload.userId, must_change_password: isDefaultPassword() });
});

export default router;
