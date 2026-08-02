import crypto from 'node:crypto';
import { getJwtSecret } from './secret.js';

// Agent tokens are stored encrypted at rest so a leaked DB backup can't be
// used to impersonate agents. Auth itself still uses the bcrypt token_hash;
// this ciphertext only exists so the panel can re-embed the token into a
// generated install script. Key derived from the JWT secret.
const PREFIX = 'enc:v1:';

function key(): Buffer {
  return crypto.createHash('sha256').update('vpsguard-agent-token:' + getJwtSecret()).digest();
}

export function encryptToken(plain: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decryptToken(stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith(PREFIX)) return stored; // legacy plaintext row
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const data = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
