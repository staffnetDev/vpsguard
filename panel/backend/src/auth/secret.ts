import crypto from 'node:crypto';
import { getDb } from '../db/index.js';

let cached: string | null = null;

/**
 * Resolves the JWT signing secret, in priority order:
 *   1. JWT_SECRET env var (recommended for production)
 *   2. A secret persisted in the DB config table (survives restarts)
 *   3. A freshly generated strong secret, then persisted
 * There is NO hardcoded fallback — a leaked build can't forge tokens.
 */
export function getJwtSecret(): string {
  if (cached) return cached;
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    cached = process.env.JWT_SECRET;
    return cached;
  }
  const db = getDb();
  const row = db.prepare("SELECT value FROM config WHERE key = 'jwt_secret'").get() as { value: string } | undefined;
  if (row?.value) {
    cached = row.value;
    return cached;
  }
  const secret = crypto.randomBytes(48).toString('hex');
  db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('jwt_secret', ?, datetime('now'))").run(secret);
  console.warn('[auth] No JWT_SECRET set — generated and persisted a random one. Set JWT_SECRET in .env to override.');
  cached = secret;
  return cached;
}
