import { useState, useEffect, useCallback } from 'react';
import API from './api';
import { useToast } from './Toast';
import { getServiceCache } from './servicesCache';

interface Agent {
  id: string; name: string; status: string; ip: string;
  os_info: string; online: boolean;
  cpu: number | null; ram_used: number | null; ram_total: number | null;
  disk_used: number | null; disk_total: number | null;
  net_rx_bytes: number | null; net_tx_bytes: number | null;
  uptime_seconds: number | null; services_status: string | null;
  last_heartbeat: string | null;
}

interface Props {
  onSelect: (id: string) => void;
}

export default function ServersList({ onSelect }: Props) {
  const { toast } = useToast();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkCmd, setBulkCmd] = useState('');
  const [bulkResults, setBulkResults] = useState<any[]>([]);
const [polling, setPolling] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const [newIp, setNewIp] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editIp, setEditIp] = useState('');
  const [search, setSearch] = useState('');

  const fetch = useCallback(async () => {
    try {
      const data = await API.fetch('/api/agents');
      if (data && !data.error) setAgents(data);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { fetch(); const i = setInterval(fetch, 5000); return () => clearInterval(i); }, [fetch]);

  const toggle = (id: string) => {
    const s = new Set(selected);
    s.has(id) ? s.delete(id) : s.add(id);
    setSelected(s);
  };
  const toggleAll = () => {
    if (selected.size === filtered.length) setSelected(new Set());
    else setSelected(new Set(filtered.map(a => a.id)));
  };

  const add = async () => {
    if (!newId.trim()) { toast('ID is required', 'error'); return; }
    const res = await API.fetch('/api/agents', {
      method: 'POST', body: JSON.stringify({ id: newId, name: newName || newId, ip: newIp })
    });
    if (res?.token) toast(`Creado: token = ${res.token}`, 'success');
    else toast('Agent created', 'success');
    setShowAdd(false); setNewId(''); setNewName(''); setNewIp('');
    fetch();
  };

  const remove = async (id: string) => {
    if (!confirm(`Delete server "${id}"?`)) return;
    await API.fetch(`/api/agents/${id}`, { method: 'DELETE' });
    toast('Server deleted');
    fetch();
  };

  const removeSelected = async () => {
    if (selected.size === 0) return;
    if (!confirm(`Delete ${selected.size} server(s)?`)) return;
    await Promise.all(Array.from(selected).map(id => API.fetch(`/api/agents/${id}`, { method: 'DELETE' })));
    toast(`${selected.size} server(s) deleted`);
    setSelected(new Set());
    fetch();
  };

  const startEdit = (a: Agent) => {
    setEditing(a.id); setEditName(a.name || ''); setEditIp(a.ip || '');
  };
  const saveEdit = async (id: string) => {
    await API.fetch(`/api/agents/${id}`, { method: 'PUT', body: JSON.stringify({ name: editName, ip: editIp }) });
    setEditing(null); toast('Server updated'); fetch();
  };

  const sendBulk = async () => {
    if (!bulkCmd.trim() || selected.size === 0) return;
    const data = await API.fetch('/api/agents/bulk/command', {
      method: 'POST', body: JSON.stringify({ agent_ids: Array.from(selected), command: bulkCmd.trim() })
    });
    if (data?.results) {
      const initial = data.results.map((r: any) => ({ ...r, output: '', exit_code: null, completed: false }));
      setBulkResults(initial);
      setPolling(true);
      const ids = initial.filter((r: any) => r.command_id).map((r: any) => r.command_id);
      if (ids.length > 0) {
        let attempts = 0;
        let cmdData: any = null;
        const poll = setInterval(async () => {
          attempts++;
          try {
            cmdData = await API.fetch(`/api/commands/bulk?ids=${ids.join(',')}`);
            if (Array.isArray(cmdData)) {
              setBulkResults(prev => prev.map((r: any) => {
                const updated = cmdData.find((c: any) => c.id === r.command_id);
                return updated && updated.status === 'completed'
                  ? { ...r, output: updated.output || '', exit_code: updated.exit_code, completed: true }
                  : r;
              }));
            }
          } catch {}
          if (attempts >= 10 || (cmdData && Array.isArray(cmdData) && cmdData.every((c: any) => c.status === 'completed'))) {
            clearInterval(poll); setPolling(false);
          }
        }, 2000);
      }
    }
  };

  const filtered = agents.filter(a => {
    if (!search) return true;
    const q = search.toLowerCase();
    return a.id.toLowerCase().includes(q) || (a.name || '').toLowerCase().includes(q) || (a.ip || '').toLowerCase().includes(q);
  });

  const parseServices = (s: string | null) => {
    if (!s) return [];
    try { const r = JSON.parse(s); return Array.isArray(r) ? r : []; } catch { return []; }
  };

  if (loading) return (
    <div className="space-y-2">
      {[1,2,3].map(i => <div key={i} className="skeleton h-12 w-full" />)}
    </div>
  );

  return (
    <div>
      {/* Top bar */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold">Servers</h2>
          <p className="text-sm text-[var(--text-secondary)]">{agents.length} total &middot; {agents.filter(a => a.online).length} online</p>
        </div>
        <div className="flex items-center gap-2">
          <input placeholder="Search servers..." value={search} onChange={e => setSearch(e.target.value)}
            className="w-56 px-3 py-1.5 text-sm" />
          <button className="btn btn-primary" onClick={() => setShowAdd(true)}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z"/></svg>
            Add Server
          </button>
        </div>
      </div>

      {/* Bulk actions bar */}
      {selected.size > 0 && (
        <div className="card p-3 flex items-center gap-3 mb-4">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <div className="flex-1 flex gap-2">
            <select value={bulkCmd} onChange={e => setBulkCmd(e.target.value)} className="text-sm">
              <option value="">-- Quick command --</option>
              <option value="restart-xui">Restart x-ui</option>
              <option value="restart-vps">Restart VPS</option>
              <option value="status-xui">Status x-ui</option>
              <option value="exec:uptime">Uptime</option>
              <option value="exec:df -h">Disk usage</option>
              <option value="exec:free -m">RAM</option>
            </select>
            <input placeholder="O exec:apt update" value={bulkCmd} onChange={e => setBulkCmd(e.target.value)}
              className="flex-1 text-sm font-mono" onKeyDown={e => e.key === 'Enter' && sendBulk()} />
            <button className="btn btn-primary" onClick={sendBulk}>Run</button>
            <button className="btn" onClick={() => setSelected(new Set())}>Clear</button>
            <button className="btn btn-danger" onClick={removeSelected}>Delete selected</button>
          </div>
        </div>
      )}

      {bulkResults.length > 0 && (
        <div className="card mb-4 overflow-hidden">
          <div className="p-3 border-b border-[var(--border-light)] flex items-center justify-between">
            <span className="text-sm font-medium">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" className="inline mr-1"><path d="M3.5 1.75a.25.25 0 0 1 .25-.25h8.5a.25.25 0 0 1 .25.25v12.5a.25.25 0 0 1-.25.25h-8.5a.25.25 0 0 1-.25-.25Z"/></svg>
              Bulk Command Results
            </span>
            <div className="flex items-center gap-2">
              {polling && <span className="text-xs text-[var(--accent)]">Polling...</span>}
              <button className="btn btn-sm" onClick={() => { setBulkResults([]); setPolling(false); }}>Clear</button>
            </div>
          </div>
          <div className="divide-y divide-[var(--border-light)]" style={{ maxHeight: 300, overflow: 'auto' }}>
            {bulkResults.map((r: any) => (
              <div key={r.agent_id} className="p-3">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-mono text-sm font-medium">{r.agent_id}</span>
                  <span className={`badge ${!r.command_id ? 'badge-red' : r.completed ? 'badge-green' : r.status === 'pending' ? 'badge-yellow' : 'badge-red'}`}>
                    {!r.command_id ? 'Offline' : r.completed ? 'Done' : 'Pending'}
                  </span>
                </div>
                {r.output && <pre className="text-xs font-mono text-[var(--text-secondary)] max-h-32 overflow-auto whitespace-pre-wrap bg-[var(--bg)] rounded p-2 mt-1">{r.output}</pre>}
                {r.exit_code !== null && r.exit_code !== undefined && (
                  <span className="text-xs text-[var(--text-tertiary)]">Exit code: {r.exit_code}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Server table */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}><input type="checkbox" checked={selected.size === filtered.length && filtered.length > 0} onChange={toggleAll} /></th>
              <th>Server</th>
              <th>Status</th>
              <th>IP</th>
              <th>CPU</th>
              <th>RAM</th>
              <th>Services</th>
              <th>Last Heartbeat</th>
              <th style={{ width: 120 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(a => (
              <tr key={a.id}>
                <td><input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} /></td>
                <td>
                  <span className="font-medium cursor-pointer hover:text-[var(--accent)]" onClick={() => onSelect(a.id)}>
                    {a.name || a.id}
                  </span>
                </td>
                <td>
                  <span className={`badge ${a.online ? 'badge-green' : 'badge-red'}`}>
                    {a.online ? 'Online' : 'Offline'}
                  </span>
                </td>
                <td className="font-mono text-xs text-[var(--text-secondary)]">{a.ip || '-'}</td>
                <td>
                  <div className="flex items-center gap-2">
                    <div className="w-16 h-1.5 bg-[var(--border-light)] rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(a.cpu ?? 0, 100)}%` }} />
                    </div>
                    <span className="text-xs text-[var(--text-secondary)]">{(a.cpu ?? 0).toFixed(1)}%</span>
                  </div>
                </td>
                <td>
                  <div className="flex items-center gap-2">
                    <div className="w-16 h-1.5 bg-[var(--border-light)] rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-[var(--green)]" style={{ width: `${a.ram_total ? Math.min((a.ram_used! / a.ram_total) * 100, 100) : 0}%` }} />
                    </div>
                    <span className="text-xs text-[var(--text-secondary)]">
                      {a.ram_total ? `${((a.ram_used! / a.ram_total) * 100).toFixed(1)}%` : '-'}
                    </span>
                  </div>
                </td>
                <td>
                  <div className="flex gap-1 flex-wrap">
                    {(() => {
                      const watchKey = 'vpsguard-watch-' + a.id;
                      let watched: string[] = [];
                      try { const stored = localStorage.getItem(watchKey); if (stored) { const p = JSON.parse(stored); if (Array.isArray(p) && p.length > 0) watched = p; } } catch {}
                      if (watched.length === 0) watched = ['sshd', 'x-ui'];
                      // Merge heartbeat data + shared cache for accurate status
                      const parsed = parseServices(a.services_status);
                      const cached = getServiceCache(a.id);
                      if (cached) {
                        cached.forEach((s: any) => { if (!parsed.find((p: any) => p.name === s.name)) parsed.push(s); });
                      }
                      return watched.map(name => {
                        const svc = parsed.find((s: any) => s.name === name);
                        const active = svc ? svc.active : null;
                        return (
                          <span key={name} className={`badge ${active === true ? 'badge-green' : active === false ? 'badge-red' : 'badge-yellow'}`}>
                            {name}
                          </span>
                        );
                      });
                    })()}
                  </div>
                </td>
                <td className="text-xs text-[var(--text-secondary)]">
                  {a.last_heartbeat ? new Date(a.last_heartbeat).toLocaleString() : 'Never'}
                </td>
                <td>
                  {editing === a.id ? (
                    <div className="flex gap-1">
                      <input value={editName} onChange={e => setEditName(e.target.value)} className="w-20 text-xs" />
                      <input value={editIp} onChange={e => setEditIp(e.target.value)} className="w-20 text-xs" />
                      <button className="btn btn-sm btn-primary" onClick={() => saveEdit(a.id)}>Save</button>
                      <button className="btn btn-sm" onClick={() => setEditing(null)}>X</button>
                    </div>
                  ) : (
                    <div className="flex gap-1">
                      <button className="btn btn-sm" onClick={() => startEdit(a)} title="Edit">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Zm.176 4.823L9.75 4.81l-6.286 6.287a.253.253 0 0 0-.064.108l-.558 1.953 1.953-.558a.253.253 0 0 0 .108-.064Zm1.238-3.763a.25.25 0 0 0-.354 0l-.44.44 1.176 1.176.44-.44a.25.25 0 0 0 0-.354Z"/></svg>
                      </button>
                      <button className="btn btn-sm btn-danger" onClick={() => remove(a.id)} title="Delete">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11 1.75V3h2.25a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5H5V1.75C5 .784 5.784 0 6.75 0h2.5C10.216 0 11 .784 11 1.75ZM4.496 6.675l.66 6.6a.25.25 0 0 0 .249.225h5.19a.25.25 0 0 0 .249-.225l.66-6.6a.75.75 0 0 1 1.492.149l-.66 6.6A1.748 1.748 0 0 1 10.595 15h-5.19a1.748 1.748 0 0 1-1.741-1.575l-.66-6.6a.75.75 0 1 1 1.492-.15Z"/></svg>
                      </button>
                      <button className="btn btn-sm" onClick={() => onSelect(a.id)} title="View">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2c-4.418 0-8 6-8 6s3.582 6 8 6 8-6 8-6-3.582-6-8-6ZM8 12a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={9} className="text-center py-12 text-[var(--text-secondary)]">No servers found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Add modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowAdd(false)}>
          <div className="card p-6 w-96" onClick={e => e.stopPropagation()}>
            <h3 className="font-semibold mb-4">Add Server</h3>
            <input placeholder="ID (ej: vps-miami)" value={newId} onChange={e => setNewId(e.target.value)}
              className="w-full mb-2 text-sm" autoFocus />
            <input placeholder="Name (ej: VPS Miami)" value={newName} onChange={e => setNewName(e.target.value)}
              className="w-full mb-2 text-sm" />
            <input placeholder="IP Address" value={newIp} onChange={e => setNewIp(e.target.value)}
              className="w-full mb-4 text-sm" onKeyDown={e => e.key === 'Enter' && add()} />
            <div className="flex gap-2">
              <button className="btn btn-primary" onClick={add}>Create</button>
              <button className="btn" onClick={() => setShowAdd(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
