import { Router, Request, Response } from 'express';
import { getDb } from '../db/index.js';
import { dispatchCommand } from '../services/command-exec.js';

const router = Router();

// GET /api/agents/:id/firewall — read stored firewall_info (from agent's periodic firewall_status messages)
router.get('/:id/firewall', (req: Request, res: Response) => {
  const { id } = req.params;
  const agent = getDb().prepare('SELECT id, firewall_info, firewall_updated_at FROM agents WHERE id = ?').get(id) as any;
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  try {
    const fw = agent.firewall_info ? JSON.parse(agent.firewall_info) : null;
    res.json({ agent_id: id, firewall: fw, updated_at: agent.firewall_updated_at });
  } catch { res.json({ agent_id: id, firewall: null }); }
});

// POST /api/agents/:id/firewall/refresh — dispatch firewall:status command to agent (returns command_id for polling)
router.post('/:id/firewall/refresh', (req: Request, res: Response) => {
  const { id } = req.params;
  const table = req.query.table || req.body?.table || 'filter';
  const agent = getDb().prepare('SELECT id FROM agents WHERE id = ?').get(id) as any;
  if (!agent) return res.status(404).json({ error: 'Agent not found' });

  const cmd = table && table !== 'filter' ? `firewall:status ${table}` : 'firewall:status';
  const result = dispatchCommand(id, cmd);
  if (!result) return res.status(503).json({ error: 'Agent offline' });

  res.json({ command_id: result.commandId, status: 'pending', table: table || 'filter' });
});

const PORT_RE = /^\d+(-\d+)?$/;
const PROTO_RE = /^(tcp|udp|both)$/;
const TABLE_RE = /^(filter|nat|mangle|raw)$/;
const CHAIN_RE = /^[a-zA-Z0-9_\-]+$/;
const IP_RE = /^[\da-f.:/]+$/i;
const NUM_RE = /^\d+$/;

// POST /api/agents/:id/firewall/rule — add firewall rule (supports filter/nat/mangle/raw)
router.post('/:id/firewall/rule', (req: Request, res: Response) => {
  const { id } = req.params;
  const { port, protocol, action, from, table, chain, to_destination, to_source, set_mark, set_tos, ttl } = req.body;

  const t = table || 'filter';
  const proto = protocol || 'tcp';

  if (!TABLE_RE.test(t)) return res.status(400).json({ error: 'Invalid table' });
  if (!PROTO_RE.test(proto)) return res.status(400).json({ error: 'Invalid protocol' });
  if (port && !PORT_RE.test(port)) return res.status(400).json({ error: 'Invalid port' });
  if (chain && !CHAIN_RE.test(chain)) return res.status(400).json({ error: 'Invalid chain' });
  if (from && !IP_RE.test(from)) return res.status(400).json({ error: 'Invalid source IP' });
  if (to_destination && !IP_RE.test(to_destination)) return res.status(400).json({ error: 'Invalid destination IP' });
  if (to_source && !IP_RE.test(to_source)) return res.status(400).json({ error: 'Invalid source IP' });
  if (set_mark && !NUM_RE.test(set_mark)) return res.status(400).json({ error: 'Invalid mark value' });
  if (set_tos && !NUM_RE.test(set_tos)) return res.status(400).json({ error: 'Invalid TOS value' });
  if (ttl && !NUM_RE.test(ttl)) return res.status(400).json({ error: 'Invalid TTL value' });

  if (t === 'filter' && !port) return res.status(400).json({ error: 'port required for filter table' });

  let parts = ['firewall:add', t];
  if (chain) parts.push(chain);
  parts.push(proto);
  if (port) parts.push(port);
  if (from) parts.push(from);

  if (t === 'nat') {
    if (action === 'DNAT' && to_destination) { parts.push('DNAT', 'to_dest', to_destination); }
    else if (action === 'SNAT' && to_source) { parts.push('SNAT', 'to_src', to_source); }
    else { parts.push('DNAT'); }
  } else if (t === 'mangle') {
    if (action === 'MARK' && set_mark) parts.push(`mark${set_mark}`);
    else if (action === 'TOS' && set_tos) parts.push(`tos${set_tos}`);
    else if (action === 'TTL' && ttl) parts.push(`ttl${ttl}`);
    else parts.push('mark1');
  } else if (t === 'raw') {
    parts.push('NOTRACK');
  } else {
    parts.push(action === 'DENY' ? 'DROP' : 'ACCEPT');
  }

  const cmd = parts.join(' ');

  const result = dispatchCommand(id, cmd);
  if (!result) return res.status(503).json({ error: 'Agent offline' });

  res.json({ command_id: result.commandId, status: 'pending', message: `Rule ${action || 'ACCEPT'} queued on ${t}/${chain || 'auto'}` });
});

// DELETE /api/agents/:id/firewall/rule — remove firewall rule
router.delete('/:id/firewall/rule', (req: Request, res: Response) => {
  const { id } = req.params;
  const { port, protocol, table, chain } = req.body;

  const t = table || 'filter';
  const proto = protocol || 'tcp';

  if (!TABLE_RE.test(t)) return res.status(400).json({ error: 'Invalid table' });
  if (!PROTO_RE.test(proto)) return res.status(400).json({ error: 'Invalid protocol' });
  if (port && !PORT_RE.test(port)) return res.status(400).json({ error: 'Invalid port' });
  if (chain && !CHAIN_RE.test(chain)) return res.status(400).json({ error: 'Invalid chain' });

  let parts = ['firewall:remove', t];
  if (chain) parts.push(chain);
  parts.push(proto);
  if (port) parts.push(port);

  const cmd = parts.join(' ');

  const result = dispatchCommand(id, cmd);
  if (!result) return res.status(503).json({ error: 'Agent offline' });

  res.json({ command_id: result.commandId, status: 'pending', message: `Delete queued from ${t}/${chain || 'auto'}` });
});

export default router;
