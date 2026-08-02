import { initDb, getDb } from './index.js';

initDb();
const db = getDb();

const migrations = [
  `ALTER TABLE agents ADD COLUMN xray_info TEXT DEFAULT NULL`,
  `ALTER TABLE agents ADD COLUMN xray_updated_at TEXT DEFAULT NULL`,
  `ALTER TABLE agents ADD COLUMN firewall_info TEXT DEFAULT NULL`,
  `ALTER TABLE agents ADD COLUMN firewall_updated_at TEXT DEFAULT NULL`,
  `ALTER TABLE agents ADD COLUMN watch_services TEXT DEFAULT '[]'`,
  `ALTER TABLE agents ADD COLUMN agent_version TEXT DEFAULT ''`,
];

for (const sql of migrations) {
  try { db.exec(sql); } catch {}
}

console.log('Migration: columns added (agent_version, xray_info, firewall_info, watch_services)');
