import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/index.js';
import { dispatchCommand } from '../services/command-exec.js';
import { buildUnitFile, SYSTEMD_DIRECTIVES, PREDEFINED_TEMPLATES } from '../services/systemd-builder.js';
import type { ServiceConfig } from '../services/systemd-builder.js';

const router = Router();

// ── Row shape returned by DB joins ────────────────────────────────────────

interface ManagedServiceRow {
  id: string;
  agent_id: string;
  name: string;
  label: string;
  description: string;
  template: string;
  config: string;
  unit_content: string;
  deploy_status: string;
  deploy_error: string;
  enabled: number;
  created_at: string;
  updated_at: string;
  agent_name?: string;
  agent_status?: string;
}

// ── Validation helpers ────────────────────────────────────────────────────

const SERVICE_NAME_RE = /^[a-zA-Z0-9_-]+$/;

function validateServiceName(name: string): string | null {
  if (!name || !name.trim()) return 'Service name is required';
  if (!SERVICE_NAME_RE.test(name)) return 'Service name must only contain letters, numbers, hyphens, and underscores';
  if (name.length > 128) return 'Service name must be 128 characters or fewer';
  return null;
}

/** Prefix with vpsguard- and escape for safe use in a single-quoted bash argument. */
function escName(name: string): string {
  const safe = name.replace(/'/g, "'\\''");
  if (safe.startsWith('vpsguard-')) return safe;
  return 'vpsguard-' + safe;
}

// ── GET / → list all managed services ─────────────────────────────────────

router.get('/', (_req, res) => {
  const db = getDb();
  const services = db.prepare(`
    SELECT ms.*, a.name AS agent_name, a.status AS agent_status
    FROM managed_services ms
    LEFT JOIN agents a ON a.id = ms.agent_id
    ORDER BY ms.created_at DESC
  `).all() as ManagedServiceRow[];
  res.json(services);
});

// ── GET /templates → directive reference + predefined templates ───────────

router.get('/templates', (_req, res) => {
  res.json({ directives: SYSTEMD_DIRECTIVES, templates: PREDEFINED_TEMPLATES });
});

// ── POST / → create a new managed service ─────────────────────────────────

router.post('/', (req, res) => {
  const { agent_id, name, label, description, template, config } = req.body as {
    agent_id?: string;
    name?: string;
    label?: string;
    description?: string;
    template?: string;
    config?: ServiceConfig;
  };

  if (!agent_id || !name) {
    res.status(400).json({ error: 'agent_id and name are required' });
    return;
  }

  const nameErr = validateServiceName(name);
  if (nameErr) {
    res.status(400).json({ error: nameErr });
    return;
  }

  const db = getDb();
  const id = uuidv4();

  const configJson = config ? JSON.stringify(config) : '{}';
  let unitContent = '';
  if (config) {
    unitContent = buildUnitFile({ ...config, name });
  }

  db.prepare(`
    INSERT INTO managed_services (id, agent_id, name, label, description, template, config, unit_content)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, agent_id, name, label ?? '', description ?? '', template ?? 'custom', configJson, unitContent);

  const created = db.prepare('SELECT * FROM managed_services WHERE id = ?').get(id) as ManagedServiceRow;
  res.status(201).json(created);
});

// ── GET /:id → single service detail ──────────────────────────────────────

router.get('/:id', (req, res) => {
  const db = getDb();
  const service = db.prepare(`
    SELECT ms.*, a.name AS agent_name, a.status AS agent_status
    FROM managed_services ms
    LEFT JOIN agents a ON a.id = ms.agent_id
    WHERE ms.id = ?
  `).get(req.params.id) as ManagedServiceRow | undefined;

  if (!service) {
    res.status(404).json({ error: 'Service not found' });
    return;
  }
  res.json(service);
});

// ── PUT /:id → update service config ─────────────────────────────────────

router.put('/:id', (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM managed_services WHERE id = ?').get(req.params.id) as
    | ManagedServiceRow
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Service not found' });
    return;
  }

  const { label, description, template, config, name } = req.body as {
    label?: string;
    description?: string;
    template?: string;
    config?: ServiceConfig;
    name?: string;
  };

  if (name) {
    const nameErr = validateServiceName(name);
    if (nameErr) {
      res.status(400).json({ error: nameErr });
      return;
    }
  }
  const resolvedName = name ?? existing.name;

  let configStr = existing.config;
  let unitContent = existing.unit_content;
  let deployStatus = existing.deploy_status;

  if (config) {
    configStr = JSON.stringify(config);
    unitContent = buildUnitFile({ ...config, name: resolvedName });
    deployStatus = 'pending';
  } else if (name && name !== existing.name) {
    // name changed but no config change: still need to rename the unit
    deployStatus = 'pending';
  }

  db.prepare(`
    UPDATE managed_services
    SET name = ?, label = ?, description = ?, template = ?,
        config = ?, unit_content = ?, deploy_status = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    resolvedName,
    label ?? existing.label,
    description ?? existing.description,
    template ?? existing.template,
    configStr,
    unitContent,
    deployStatus,
    req.params.id,
  );

  const updated = db.prepare('SELECT * FROM managed_services WHERE id = ?').get(req.params.id) as ManagedServiceRow;
  res.json(updated);
});

// ── DELETE /:id → hard delete (also attempt cleanup on agent) ─────────────

router.delete('/:id', (req, res) => {
  const db = getDb();
  const service = db.prepare('SELECT * FROM managed_services WHERE id = ?').get(req.params.id) as
    | ManagedServiceRow
    | undefined;

  if (!service) {
    res.status(404).json({ error: 'Service not found' });
    return;
  }

  // Best-effort cleanup on the agent — ignore result so delete works offline
  const safeName = escName(service.name);
  dispatchCommand(service.agent_id, `service:stop ${safeName}`);
  dispatchCommand(service.agent_id, `service:disable ${safeName}`);
  dispatchCommand(service.agent_id, `service:rm-unit ${safeName}`);

  db.prepare('DELETE FROM managed_services WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ── POST /:id/deploy → generate unit file + push to agent ────────────────

router.post('/:id/deploy', (req, res) => {
  const db = getDb();
  const service = db.prepare('SELECT * FROM managed_services WHERE id = ?').get(req.params.id) as
    | ManagedServiceRow
    | undefined;

  if (!service) {
    res.status(404).json({ error: 'Service not found' });
    return;
  }

  // Parse stored config and build fresh unit content
  const parsedConfig = JSON.parse(service.config) as ServiceConfig;
  const unitContent = buildUnitFile({ ...parsedConfig, name: service.name });
  const base64Content = Buffer.from(unitContent, 'utf-8').toString('base64');

  // Mark as deploying in DB
  db.prepare(`
    UPDATE managed_services
    SET unit_content = ?, deploy_status = 'deploying', updated_at = datetime('now')
    WHERE id = ?
  `).run(unitContent, req.params.id);

  const safeName = escName(service.name);

  // Send write-unit command to agent
  const writeResult = dispatchCommand(
    service.agent_id,
    `service:write-unit ${safeName} ${base64Content}`,
  );

  if (!writeResult) {
    db.prepare(`
      UPDATE managed_services
      SET deploy_status = 'error', deploy_error = 'Agent offline', updated_at = datetime('now')
      WHERE id = ?
    `).run(req.params.id);
    res.status(503).json({ error: 'Agent offline' });
    return;
  }

  // Fire daemon-reload and enable (best-effort).
  dispatchCommand(service.agent_id, 'exec:systemctl daemon-reload');
  dispatchCommand(service.agent_id, `service:enable ${safeName}`);

  // Agent received the commands — mark as deployed
  db.prepare(`
    UPDATE managed_services
    SET deploy_status = 'deployed', deploy_error = '', updated_at = datetime('now')
    WHERE id = ?
  `).run(req.params.id);

  res.json({ command_id: writeResult.commandId, status: 'deployed' });
});

// ── Action helpers ────────────────────────────────────────────────────────

const SERVICE_ACTIONS = ['start', 'stop', 'restart', 'enable', 'disable'] as const;

for (const action of SERVICE_ACTIONS) {
  router.post(`/:id/${action}`, (req, res) => {
    const db = getDb();
    const service = db.prepare('SELECT * FROM managed_services WHERE id = ?').get(req.params.id) as
      | ManagedServiceRow
      | undefined;

    if (!service) {
      res.status(404).json({ error: 'Service not found' });
      return;
    }

    const result = dispatchCommand(service.agent_id, `service:${action} ${escName(service.name)}`);
    if (!result) {
      res.status(503).json({ error: 'Agent offline' });
      return;
    }

    if (action === 'enable') {
      db.prepare("UPDATE managed_services SET enabled = 1, updated_at = datetime('now') WHERE id = ?").run(req.params.id);
    } else if (action === 'disable') {
      db.prepare("UPDATE managed_services SET enabled = 0, updated_at = datetime('now') WHERE id = ?").run(req.params.id);
    }

    res.json({ command_id: result.commandId, status: 'pending' });
  });
}

// ── GET /:id/logs → journalctl via agent ──────────────────────────────────

router.get('/:id/logs', (req, res) => {
  const db = getDb();
  const service = db.prepare('SELECT * FROM managed_services WHERE id = ?').get(req.params.id) as
    | ManagedServiceRow
    | undefined;

  if (!service) {
    res.status(404).json({ error: 'Service not found' });
    return;
  }

  const n = Math.min(Math.max(parseInt(req.query.lines as string) || 50, 1), 500);
  const result = dispatchCommand(
    service.agent_id,
    `exec:journalctl -u ${escName(service.name)} -n ${n} --no-pager`,
  );

  if (!result) {
    res.status(503).json({ error: 'Agent offline' });
    return;
  }

  res.json({ command_id: result.commandId, status: 'pending' });
});

export default router;
