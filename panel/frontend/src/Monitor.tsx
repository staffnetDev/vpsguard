import { useState, useEffect, useCallback } from 'react';
import API from './api';

interface Target {
  id: string;
  agent_id: string;
  type: 'service' | 'tcp_port' | 'tcp_connect' | 'http';
  target: string;
  label: string;
  check_interval: number;
  enabled: number;
  created_at: string;
  updated_at: string;
  agent_name?: string;
  agent_online?: number;
  current_down: number;
}

interface DowntimeEvent {
  id: string;
  target_id: string;
  agent_id: string;
  type: string;
  target: string;
  label: string;
  down_at: string;
  up_at: string | null;
  duration_seconds: number | null;
  resolved: number;
}

interface MonitorStats {
  totalTargets: number;
  activeDowntimes: number;
  totalIncidents: number;
  avgRecovery: number;
  last24h: number;
  perAgent: { agent_id: string; incidents: number; current_down: number }[];
}

const TYPE_LABELS: Record<string, string> = {
  service: 'Service (systemctl)',
  tcp_port: 'Port Local (ss)',
  tcp_connect: 'TCP Remote (nc)',
  http: 'HTTP (curl)',
};

export default function MonitorPage() {
  const [targets, setTargets] = useState<Target[]>([]);
  const [events, setEvents] = useState<DowntimeEvent[]>([]);
  const [stats, setStats] = useState<MonitorStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [agents, setAgents] = useState<{ id: string; name: string; online: boolean }[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [editDraft, setEditDraft] = useState<Record<string, { label: string; target: string; interval: string }>>({});

  // Form state
  const [formAgent, setFormAgent] = useState('');
  const [formType, setFormType] = useState<'service' | 'tcp_port' | 'tcp_connect' | 'http'>('service');
  const [formTarget, setFormTarget] = useState('');
  const [formLabel, setFormLabel] = useState('');
  const [formInterval, setFormInterval] = useState('30');

  // Service browser
  const [showServicePicker, setShowServicePicker] = useState(false);
  const [availableServices, setAvailableServices] = useState<string[]>([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [serviceSearch, setServiceSearch] = useState('');

  const fetchTargets = useCallback(async () => {
    const data = await API.fetch('/api/monitor/targets');
    if (Array.isArray(data)) setTargets(data);
  }, []);


  const fetchStats = useCallback(async () => {
    const data = await API.fetch('/api/monitor/stats');
    if (data && !data.error) setStats(data);
  }, []);

  const fetchAgents = useCallback(async () => {
    const data = await API.fetch('/api/agents');
    if (Array.isArray(data)) setAgents(data);
  }, []);

  // Initial load shows skeleton; background refresh updates data silently, no flicker
  const loadAll = useCallback(async () => {
    await Promise.all([fetchTargets(), fetchStats(), fetchAgents()]);
  }, [fetchTargets, fetchStats, fetchAgents]);

  useEffect(() => {
    loadAll().then(() => setLoading(false));
    const i = setInterval(loadAll, 15000);
    return () => clearInterval(i);
  }, [loadAll]);

  const addTarget = async () => {
    if (!formAgent || !formTarget.trim()) return;
    const res = await API.fetch('/api/monitor/targets', {
      method: 'POST',
      body: JSON.stringify({
        agent_id: formAgent,
        type: formType,
        target: formTarget.trim(),
        label: formLabel.trim() || formTarget.trim(),
        check_interval: parseInt(formInterval) || 30,
      }),
    });
    if (res && !res.error) {
      setShowAdd(false);
      resetForm();
      loadAll();
    }
  };

  const updateTarget = async (id: string, data: Partial<Target>) => {
    await API.fetch(`/api/monitor/targets/${id}`, { method: 'PUT', body: JSON.stringify(data) });
    setEditingId(null);
    loadAll();
  };

  const deleteTarget = async (id: string) => {
    await API.fetch(`/api/monitor/targets/${id}`, { method: 'DELETE' });
    loadAll();
  };

  const toggleEnabled = async (t: Target) => {
    await API.fetch(`/api/monitor/targets/${t.id}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: t.enabled ? 0 : 1 }),
    });
    loadAll();
  };

  const resetForm = () => {
    setFormAgent('');
    setFormType('service');
    setFormTarget('');
    setFormLabel('');
    setFormInterval('30');
  };

  // Fetch available services from an agent (for service-type targets)
  const fetchServices = async (agentId: string) => {
    setServicesLoading(true);
    setAvailableServices([]);
    try {
      const res = await API.fetch(`/api/agents/${agentId}/services`);
      if (res?.command_id) {
        let attempts = 0;
        const poll = setInterval(async () => {
          attempts++;
          try {
            const cmdRes = await API.fetch(`/api/commands/bulk?ids=${res.command_id}`);
            if (Array.isArray(cmdRes) && cmdRes.length > 0 && cmdRes[0].status === 'completed') {
              const output = cmdRes[0].output || '[]';
              const parsed = JSON.parse(output);
              if (Array.isArray(parsed)) {
                setAvailableServices(parsed.map((s: any) => s.name).filter(Boolean).sort());
              }
              clearInterval(poll);
              setServicesLoading(false);
            }
            if (attempts > 15) { clearInterval(poll); setServicesLoading(false); }
          } catch { if (attempts > 15) { clearInterval(poll); setServicesLoading(false); } }
        }, 1000);
      } else { setServicesLoading(false); }
    } catch { setServicesLoading(false); }
    setShowServicePicker(true);
  };

  const pickService = (name: string) => {
    setFormTarget(name);
    if (!formLabel) setFormLabel(name);
    setShowServicePicker(false);
  };

  const loadHistory = async (targetId: string) => {
    if (showHistory === targetId) { setShowHistory(null); return; }
    setShowHistory(targetId);
    setHistoryLoading(true);
    const data = await API.fetch(`/api/monitor/events?target_id=${targetId}&limit=50`);
    if (Array.isArray(data)) setEvents(data);
    setHistoryLoading(false);
  };

  function formatDuration(seconds: number | null): string {
    if (seconds === null || seconds === undefined) return '—';
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `${h}h ${m}m`;
  }

  function formatTime(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso + 'Z').toLocaleString();
  }

  const getAgentName = (id: string) => agents.find(a => a.id === id);

  if (loading) return (
    <div>
      <div className="skeleton h-24 w-full mb-4" />
      <div className="skeleton h-48 w-full" />
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-semibold">Monitor de Servicios</h2>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Servicios monitoreados con historial de caídas
          </p>
        </div>
        <button onClick={() => setShowAdd(true)} className="btn btn-primary">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z"/></svg>
          Nuevo Target
        </button>
      </div>

      {/* Stats cards */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          <div className="card p-3">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Targets Activos</p>
            <p className="text-xl font-semibold mt-1">{stats.totalTargets}</p>
          </div>
          <div className="card p-3">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Caídas (24h)</p>
            <p className="text-xl font-semibold mt-1" style={{ color: stats.last24h > 0 ? 'var(--red)' : 'var(--green)' }}>{stats.last24h}</p>
          </div>
          <div className="card p-3">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Incidentes Total</p>
            <p className="text-xl font-semibold mt-1">{stats.totalIncidents}</p>
          </div>
          <div className="card p-3">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Ahora Caídos</p>
            <p className="text-xl font-semibold mt-1" style={{ color: stats.activeDowntimes > 0 ? 'var(--red)' : 'var(--green)' }}>{stats.activeDowntimes}</p>
          </div>
          <div className="card p-3">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Avg Recovery</p>
            <p className="text-xl font-semibold mt-1">{formatDuration(stats.avgRecovery)}</p>
          </div>
        </div>
      )}

      {/* Add form modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowAdd(false)}>
          <div className="card p-6 w-[480px]" onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)' }}>
            <h3 className="font-semibold mb-4">Nuevo Target de Monitoreo</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Servidor</label>
                <select value={formAgent} onChange={e => setFormAgent(e.target.value)} className="w-full text-sm">
                  <option value="">Seleccionar...</option>
                  {agents.filter(a => a.online).map(a => (
                    <option key={a.id} value={a.id}>{a.name || a.id}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Tipo</label>
                <select value={formType} onChange={e => setFormType(e.target.value as any)} className="w-full text-sm">
                  {Object.entries(TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>
                  {formType === 'service' ? 'Nombre del servicio' :
                   formType === 'tcp_port' ? 'Puerto (ej: 80, 443)' :
                   formType === 'tcp_connect' ? 'Host:Puerto (ej: google.com:80)' :
                   'URL completa (ej: https://ejemplo.com/health)'}
                </label>
                <div className="flex gap-2">
                  <input value={formTarget} onChange={e => setFormTarget(e.target.value)}
                    placeholder={
                      formType === 'service' ? 'nginx' :
                      formType === 'tcp_port' ? '80' :
                      formType === 'tcp_connect' ? 'ejemplo.com:80' :
                      'https://...'
                    }
                    className="flex-1 text-sm" autoFocus />
                  {formType === 'service' && formAgent && (
                    <button onClick={() => fetchServices(formAgent)} disabled={servicesLoading}
                      className="btn btn-sm shrink-0">
                      {servicesLoading ? '...' : 'Browse'}
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Etiqueta (opcional)</label>
                <input value={formLabel} onChange={e => setFormLabel(e.target.value)}
                  placeholder="Ej: Nginx Web Server" className="w-full text-sm" />
              </div>
              <div>
                <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Intervalo (segundos)</label>
                <input value={formInterval} onChange={e => setFormInterval(e.target.value)}
                  type="number" min="10" max="300" className="w-24 text-sm" />
              </div>
              <div className="flex gap-2 pt-2">
                <button onClick={addTarget} className="btn btn-primary">Crear Target</button>
                <button onClick={() => setShowAdd(false)} className="btn">Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Service picker modal */}
      {showServicePicker && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowServicePicker(false)}>
          <div className="card p-6 w-[500px] max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)' }}>
            <h3 className="font-semibold mb-3">Seleccionar Servicio</h3>
            <input value={serviceSearch} onChange={e => setServiceSearch(e.target.value)}
              placeholder="Filtrar servicios..." className="w-full text-sm mb-3" autoFocus />
            <div className="flex-1 overflow-auto space-y-0.5 min-h-0">
              {availableServices
                .filter(s => !serviceSearch || s.toLowerCase().includes(serviceSearch.toLowerCase()))
                .map(s => (
                  <button key={s} onClick={() => pickService(s)}
                    className="w-full text-left py-1.5 px-3 rounded text-sm hover:bg-[var(--accent-bg)] transition-colors"
                    style={{ color: 'var(--text)' }}>
                    <code className="font-mono">{s}</code>
                  </button>
                ))}
              {availableServices.length === 0 && !servicesLoading && (
                <p className="text-sm text-center py-8" style={{ color: 'var(--text-secondary)' }}>
                  No se pudieron obtener servicios del agente
                </p>
              )}
              {servicesLoading && (
                <p className="text-sm text-center py-8" style={{ color: 'var(--text-secondary)' }}>
                  Cargando servicios...
                </p>
              )}
            </div>
            <div className="mt-3 pt-3 border-t flex justify-end" style={{ borderColor: 'var(--border-light)' }}>
              <button onClick={() => setShowServicePicker(false)} className="btn btn-sm">Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {/* Targets list */}
      {targets.length === 0 && !showAdd && (
        <div className="text-center py-16" style={{ color: 'var(--text-secondary)' }}>
          No hay targets de monitoreo. Crea uno nuevo.
        </div>
      )}

      <div className="space-y-3">
        {targets.map(t => {
          const agent = getAgentName(t.agent_id);
          const isEditing = editingId === t.id;
          return (
            <div key={t.id} className="card p-4">
              {/* Header row */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${t.enabled ? (t.current_down > 0 ? 'bg-red-500' : 'bg-green-500') : 'bg-gray-400'}`} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm truncate">{t.label || t.target}</span>
                      <code className="text-xs px-1.5 py-0.5 rounded" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        {t.type}
                      </code>
                      <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                        → {t.target}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                        {agent ? (agent.name || agent.id) : t.agent_id}
                      </span>
                      {!t.enabled && <span className="badge badge-yellow">Paused</span>}
                      {t.current_down > 0 && <span className="badge badge-red">DOWN</span>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => loadHistory(t.id)}
                    className="btn btn-sm" title="Ver historial">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Z"/><path d="M8 3.5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 3.5Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>
                  </button>
                  <button onClick={() => {
                    if (isEditing) { setEditingId(null); return; }
                    setEditingId(t.id);
                    setEditDraft(prev => ({ ...prev, [t.id]: { label: t.label, target: t.target, interval: String(t.check_interval) } }));
                  }} className="btn btn-sm" title="Editar">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Zm.176 4.823L9.75 4.81l-6.286 6.287a.253.253 0 0 0-.064.108l-.558 1.953 1.953-.558a.253.253 0 0 0 .108-.064Zm1.238-3.763a.25.25 0 0 0-.354 0l-.44.44 1.176 1.176.44-.44a.25.25 0 0 0 0-.354Z"/></svg>
                  </button>
                  <button onClick={() => toggleEnabled(t)}
                    className="btn btn-sm" title={t.enabled ? 'Pausar' : 'Reanudar'}>
                    {t.enabled ? (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2a1 1 0 0 1 1 1v10a1 1 0 0 1-2 0V3a1 1 0 0 1 1-1Zm8 0a1 1 0 0 1 1 1v10a1 1 0 0 1-2 0V3a1 1 0 0 1 1-1Z"/></svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M3 2.99a1 1 0 0 1 1.612-.792l9.174 7.01a1 1 0 0 1 0 1.585l-9.174 7.01A1 1 0 0 1 3 17.01Z"/></svg>
                    )}
                  </button>
                  <button onClick={() => { if (confirm('Eliminar target?')) deleteTarget(t.id); }}
                    className="btn btn-sm hover:text-red-400" title="Eliminar" style={{ color: 'var(--text-tertiary)' }}>
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M6.5 1.75a.25.25 0 0 1 .25-.25h2.5a.25.25 0 0 1 .25.25V3h-3V1.75Zm4.5 0V3h2.25a.75.75 0 0 1 0 1.5h-.75l-.59 8.87A1.75 1.75 0 0 1 9.72 15H6.28a1.75 1.75 0 0 1-1.74-1.63L3.95 4.5h-.7a.75.75 0 0 1 0-1.5H5.5V1.75C5.5.784 6.284 0 7.25 0h1.5C9.216 0 10 .784 10 1.75ZM5.12 4.5l.59 8.65a.25.25 0 0 0 .248.23h3.64a.25.25 0 0 0 .248-.23l.59-8.65H5.12Z"/></svg>
                  </button>
                </div>
              </div>

              {/* Inline edit form */}
              {isEditing && editDraft[t.id] && (
                <div className="mt-3 pt-3 border-t flex flex-wrap gap-2 items-end" style={{ borderColor: 'var(--border-light)' }}>
                  <div className="flex-1 min-w-[120px]">
                    <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Label</label>
                    <input value={editDraft[t.id]?.label ?? ''}
                      onChange={e => setEditDraft(prev => ({ ...prev, [t.id]: { ...prev[t.id], label: e.target.value } }))}
                      className="w-full text-sm" />
                  </div>
                  <div className="flex-1 min-w-[120px]">
                    <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Target</label>
                    <input value={editDraft[t.id]?.target ?? ''}
                      onChange={e => setEditDraft(prev => ({ ...prev, [t.id]: { ...prev[t.id], target: e.target.value } }))}
                      className="w-full text-sm" />
                  </div>
                  <div className="w-24">
                    <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Intervalo</label>
                    <input value={editDraft[t.id]?.interval ?? '30'}
                      onChange={e => setEditDraft(prev => ({ ...prev, [t.id]: { ...prev[t.id], interval: e.target.value } }))}
                      type="number" min="10" className="w-full text-sm" />
                  </div>
                  <button onClick={() => {
                    const draft = editDraft[t.id];
                    if (!draft) return;
                    updateTarget(t.id, { label: draft.label, target: draft.target, check_interval: parseInt(draft.interval) || 30 });
                  }} className="btn btn-sm btn-primary">Save</button>
                  <button onClick={() => setEditingId(null)} className="btn btn-sm">Cancel</button>
                </div>
              )}

              {/* History section */}
              {showHistory === t.id && (
                <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--border-light)' }}>
                  <h4 className="text-sm font-medium mb-2">Historial de Caídas</h4>
                  {historyLoading ? (
                    <div className="skeleton h-20 w-full" />
                  ) : events.filter(e => e.target_id === t.id).length === 0 ? (
                    <p className="text-sm py-3 text-center" style={{ color: 'var(--text-secondary)' }}>
                      Sin incidentes registrados
                    </p>
                  ) : (
                    <div className="space-y-1 max-h-60 overflow-auto">
                      {events.filter(e => e.target_id === t.id).map(e => (
                        <div key={e.id} className="flex items-center justify-between py-1.5 px-2 rounded text-xs"
                          style={{ background: 'var(--bg)' }}>
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${e.resolved ? 'bg-green-500' : 'bg-red-500'}`} />
                            <span className="truncate">{formatTime(e.down_at)}</span>
                            {e.up_at && <span className="text-[var(--text-tertiary)]">→ {formatTime(e.up_at)}</span>}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-medium">{formatDuration(e.duration_seconds)}</span>
                            <span className={`badge ${e.resolved ? 'badge-green' : 'badge-red'}`}>
                              {e.resolved ? 'Recovered' : 'Down'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
