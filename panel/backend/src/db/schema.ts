import bcrypt from 'bcryptjs';

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  token TEXT NOT NULL,
  token_hash TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  os_info TEXT DEFAULT '',
  status TEXT DEFAULT 'offline',
  last_heartbeat TEXT,
  registered_at TEXT DEFAULT (datetime('now')),
  config_services TEXT DEFAULT '[]',
  watch_services TEXT DEFAULT '[]',
  xray_info TEXT DEFAULT NULL,
  xray_updated_at TEXT DEFAULT NULL,
  firewall_info TEXT DEFAULT NULL,
  firewall_updated_at TEXT DEFAULT NULL,
  agent_version TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id TEXT NOT NULL,
  cpu REAL DEFAULT 0,
  ram_total REAL DEFAULT 0,
  ram_used REAL DEFAULT 0,
  disk_total REAL DEFAULT 0,
  disk_used REAL DEFAULT 0,
  net_rx_bytes INTEGER DEFAULT 0,
  net_tx_bytes INTEGER DEFAULT 0,
  uptime_seconds INTEGER DEFAULT 0,
  services_status TEXT DEFAULT '{}',
  collected_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (agent_id) REFERENCES agents(id)
);

CREATE INDEX IF NOT EXISTS idx_metrics_agent_time ON metrics(agent_id, collected_at);

CREATE TABLE IF NOT EXISTS command_logs (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  command TEXT NOT NULL,
  command_type TEXT DEFAULT 'exec',
  status TEXT DEFAULT 'pending',
  output TEXT DEFAULT '',
  exit_code INTEGER,
  requested_at TEXT DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (agent_id) REFERENCES agents(id)
);

CREATE INDEX IF NOT EXISTS idx_commands_agent ON command_logs(agent_id, requested_at);

CREATE TABLE IF NOT EXISTS ssh_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id TEXT NOT NULL,
  ip TEXT NOT NULL,
  username TEXT DEFAULT '',
  status TEXT DEFAULT 'failed',
  attempt_count INTEGER DEFAULT 1,
  first_seen TEXT DEFAULT (datetime('now')),
  last_seen TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (agent_id) REFERENCES agents(id)
);

CREATE INDEX IF NOT EXISTS idx_ssh_agent_ip ON ssh_logs(agent_id, ip);

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  command TEXT NOT NULL,
  schedule_type TEXT NOT NULL DEFAULT 'minutes' CHECK(schedule_type IN ('minutes','hours')),
  schedule_value INTEGER NOT NULL DEFAULT 60,
  status TEXT NOT NULL DEFAULT 'pending',
  last_run_at TEXT,
  last_result TEXT,
  run_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (agent_id) REFERENCES agents(id)
);

CREATE TABLE IF NOT EXISTS task_history (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  output TEXT DEFAULT '',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tasks_agent ON tasks(agent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_task_history_task ON task_history(task_id);

CREATE TABLE IF NOT EXISTS monitor_targets (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('service','tcp_port','tcp_connect','http')),
  target TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  check_interval INTEGER NOT NULL DEFAULT 30,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS downtime_events (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  type TEXT NOT NULL,
  target TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  down_at TEXT NOT NULL,
  up_at TEXT,
  duration_seconds INTEGER,
  resolved INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (target_id) REFERENCES monitor_targets(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_downtime_target ON downtime_events(target_id);
CREATE INDEX IF NOT EXISTS idx_downtime_resolved ON downtime_events(resolved);
CREATE INDEX IF NOT EXISTS idx_downtime_agent ON downtime_events(agent_id);

CREATE TABLE IF NOT EXISTS managed_services (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  description TEXT DEFAULT '',
  template TEXT NOT NULL DEFAULT 'custom',
  config TEXT NOT NULL DEFAULT '{}',
  unit_content TEXT NOT NULL DEFAULT '',
  deploy_status TEXT NOT NULL DEFAULT 'pending',
  deploy_error TEXT DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_managed_services_agent ON managed_services(agent_id);
CREATE INDEX IF NOT EXISTS idx_managed_services_deploy ON managed_services(deploy_status);
`;

// Helper: validate agent token against stored hash
export function verifyAgentToken(plainToken: string, agentId: string): boolean {
  const { getDb } = require('./index.js');
  const db = getDb();
  const agent = db.prepare('SELECT token, token_hash FROM agents WHERE id = ?').get(agentId) as any;
  if (!agent) return false;
  
  // Compare plaintext (fallback for old tokens)
  if (agent.token === plainToken) return true;
  
  // Compare hash (for new tokens)
  if (agent.token_hash && bcrypt.compareSync(plainToken, agent.token_hash)) return true;
  
  return false;
}

// Helper: hash and store agent token
export function storeAgentWithToken(agentId: string, plainToken: string, name: string, ip: string): void {
  const { getDb } = require('./index.js');
  const db = getDb();
  const hash = bcrypt.hashSync(plainToken, 10);
  db.prepare(
    'INSERT OR REPLACE INTO agents (id, token, token_hash, name, ip, status) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(agentId, plainToken, hash, name, ip, 'offline');
}
