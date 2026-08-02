import { useState, useEffect, useCallback } from 'react';
import API from './api';

interface CmdLog {
  id: string; agent_id: string; command: string;
  status: string; output: string; exit_code: number | null;
  requested_at: string;
}

export default function Logs() {
  const [logs, setLogs] = useState<CmdLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [agentFilter, setAgentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const fetchLogs = useCallback(async () => {
    try {
      const data = await API.fetch('/api/logs');
      if (Array.isArray(data)) setLogs(data);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { fetchLogs(); const i = setInterval(fetchLogs, 5000); return () => clearInterval(i); }, [fetchLogs]);

  const toggleExpand = (id: string) => {
    const s = new Set(expanded);
    s.has(id) ? s.delete(id) : s.add(id);
    setExpanded(s);
  };

  const agents = [...new Set(logs.map(l => l.agent_id))];

  const filtered = logs.filter(l => {
    if (agentFilter !== 'all' && l.agent_id !== agentFilter) return false;
    if (statusFilter !== 'all' && l.status !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return l.command.toLowerCase().includes(q) || l.agent_id.toLowerCase().includes(q) || (l.output || '').toLowerCase().includes(q);
    }
    return true;
  });

  if (loading) return <div className="space-y-2">{[1,2,3,4,5].map(i => <div key={i} className="skeleton h-12 w-full" />)}</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold">Activity Logs</h2>
          <p className="text-sm text-[var(--text-secondary)]">{logs.length} total commands</p>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-3 flex items-center gap-3 mb-4 flex-wrap">
        <input placeholder="Search commands..." value={search} onChange={e => setSearch(e.target.value)}
          className="flex-1 min-w-[200px] text-sm" />
        <select value={agentFilter} onChange={e => setAgentFilter(e.target.value)} className="text-sm">
          <option value="all">All Servers</option>
          {agents.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="text-sm">
          <option value="all">All Status</option>
          <option value="completed">Completed</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
        </select>
        <button className="btn btn-sm" onClick={() => { setSearch(''); setAgentFilter('all'); setStatusFilter('all'); }}>
          Clear filters
        </button>
      </div>

      {/* Log entries */}
      <div className="space-y-2">
        {filtered.map(l => (
          <div key={l.id} className={`card ${expanded.has(l.id) ? '' : ''}`}>
            <div className="flex items-center gap-3 p-3 cursor-pointer" onClick={() => toggleExpand(l.id)}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"
                style={{ transform: expanded.has(l.id) ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}>
                <path d="M6.427 4.427a.25.25 0 0 1 .354 0l3.896 3.896a.25.25 0 0 1 0 .354l-3.896 3.896a.25.25 0 0 1-.354-.354l3.72-3.72-3.72-3.72a.25.25 0 0 1 0-.354Z"/>
              </svg>
              <span className="badge badge ${l.status === 'completed' ? 'badge-green' : l.status === 'pending' ? 'badge-yellow' : 'badge-red'}">
                {l.status}
              </span>
              <span className="text-xs text-[var(--text-secondary)] font-mono">{l.agent_id}</span>
              <code className="text-sm text-[var(--accent)] font-mono flex-1 truncate">$ {l.command}</code>
              <span className="text-xs text-[var(--text-tertiary)] shrink-0">
                {new Date(l.requested_at).toLocaleString()}
              </span>
            </div>
            {expanded.has(l.id) && (
              <div className="border-t border-[var(--border-light)] p-3">
                {l.output && (
                  <pre className="text-xs font-mono text-[var(--text-secondary)] whitespace-pre-wrap mb-2 max-h-48 overflow-auto">
                    {l.output}
                  </pre>
                )}
                <div className="flex gap-4 text-xs text-[var(--text-tertiary)]">
                  {l.exit_code !== null && <span>Exit code: {l.exit_code}</span>}
                  <span>ID: {l.id}</span>
                </div>
              </div>
            )}
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="text-center py-12 text-[var(--text-secondary)]">No logs found</div>
        )}
      </div>
    </div>
  );
}
