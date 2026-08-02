import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { config } from '../config.js';
import { SCHEMA_SQL } from './schema.js';

let db: Database.Database;

const MIGRATIONS = [
  `ALTER TABLE agents ADD COLUMN xray_info TEXT DEFAULT NULL`,
  `ALTER TABLE agents ADD COLUMN xray_updated_at TEXT DEFAULT NULL`,
  `ALTER TABLE agents ADD COLUMN firewall_info TEXT DEFAULT NULL`,
  `ALTER TABLE agents ADD COLUMN firewall_updated_at TEXT DEFAULT NULL`,
  `ALTER TABLE agents ADD COLUMN watch_services TEXT DEFAULT '[]'`,
  `ALTER TABLE agents ADD COLUMN agent_version TEXT DEFAULT ''`,
  `ALTER TABLE downtime_events ADD COLUMN alerted INTEGER DEFAULT 0`,
];

export function initDb(): Database.Database {
  const dbDir = path.dirname(config.dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  db = new Database(config.dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(SCHEMA_SQL);

  for (const sql of MIGRATIONS) {
    try { db.exec(sql); } catch {}
  }

  return db;
}

export function getDb(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDb() first.');
  }
  return db;
}
