import { Router, Request, Response } from 'express';
import { getDb } from '../db/index.js';
import { startBot } from '../services/telegram-bot.js';

const router = Router();

// GET /api/settings/telegram — current telegram config
router.get('/telegram', (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const token = db.prepare("SELECT value FROM config WHERE key = 'telegram_bot_token'").get() as
      | { value: string }
      | undefined;
    const chatId = db.prepare("SELECT value FROM config WHERE key = 'telegram_chat_id'").get() as
      | { value: string }
      | undefined;
    const rawToken = token?.value || '';
    const masked = rawToken.length > 8 ? rawToken.slice(0, 4) + '...' + rawToken.slice(-4) : rawToken;
    res.json({
      configured: !!(token?.value && chatId?.value),
      bot_token: masked,
      chat_id: chatId?.value || '',
      has_token: !!rawToken,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/settings/telegram — save telegram config
router.put('/telegram', async (req: Request, res: Response) => {
  try {
    const { bot_token, chat_id } = req.body as { bot_token?: string; chat_id?: string };
    if (!bot_token || !chat_id) {
      res.status(400).json({ error: 'bot_token and chat_id are required' });
      return;
    }
    const db = getDb();
    db.prepare(
      "INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('telegram_bot_token', ?, datetime('now'))",
    ).run(bot_token);
    db.prepare(
      "INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('telegram_chat_id', ?, datetime('now'))",
    ).run(chat_id);
    // Ensure bot is running (idempotent — no-op if already running)
    startBot();
    res.json({ success: true, configured: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/settings/telegram/test — send a test message with full API response
router.post('/telegram/test', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const token = db.prepare("SELECT value FROM config WHERE key = 'telegram_bot_token'").get() as { value: string } | undefined;
    const chatId = db.prepare("SELECT value FROM config WHERE key = 'telegram_chat_id'").get() as { value: string } | undefined;

    if (!token?.value || !chatId?.value) {
      res.status(400).json({ error: 'Telegram not configured. Save token and chat ID first.' });
      return;
    }

    const tgRes = await fetch(`https://api.telegram.org/bot${token.value}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId.value,
        text: '✅ *Prueba exitosa* — Tu bot de Telegram funciona correctamente.',
        parse_mode: 'Markdown',
      }),
    });

    const tgData = await tgRes.json();

    if (!tgRes.ok) {
      // Return the Telegram error so the user can see what's wrong
      res.status(400).json({
        error: `Telegram API error (HTTP ${tgRes.status})`,
        telegram_response: tgData,
        tip: tgData.description?.includes('chat not found')
          ? 'The chat ID is wrong. Open Telegram, message your bot, then visit https://api.telegram.org/bot<TOKEN>/getUpdates to find the correct chat_id.'
          : tgData.description?.includes('bot token')
          ? 'The bot token is invalid. Create a new one via @BotFather.'
          : 'Check your token and chat ID, and make sure you sent /start to the bot.',
      });
      return;
    }

    res.json({ success: true, telegram_response: tgData });
  } catch (err: any) {
    res.status(500).json({ error: `Network error: ${err.message}` });
  }
});

// GET /api/settings/panel-url — current panel URL
router.get('/panel-url', (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const row = db.prepare("SELECT value FROM config WHERE key = 'panel_url'").get() as { value: string } | undefined;
    res.json({ panel_url: row?.value || '' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/settings/panel-url — save panel URL
router.put('/panel-url', (req: Request, res: Response) => {
  try {
    const { panel_url } = req.body as { panel_url?: string };
    const url = (panel_url || '').trim().replace(/\/+$/, '');
    if (url && !/^https?:\/\/.+/.test(url)) {
      res.status(400).json({ error: 'URL must start with http:// or https://' });
      return;
    }
    const db = getDb();
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('panel_url', ?, datetime('now'))").run(url);
    res.json({ success: true, panel_url: url });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
