import { useState, useEffect, useCallback } from 'react';
import API from './api';
import { useToast } from './Toast';

/* ─── Types ──────────────────────────────────────────────────────────────── */

export interface ServiceConfig {
  exec_start: string;
  description?: string;
  type?: 'simple' | 'forking' | 'oneshot' | 'notify' | 'dbus';
  user?: string;
  group?: string;
  working_directory?: string;
  exec_stop?: string;
  exec_reload?: string;
  exec_start_pre?: string;
  exec_start_post?: string;
  restart?: 'no' | 'always' | 'on-success' | 'on-failure' | 'on-abnormal' | 'on-watchdog' | 'on-abort';
  restart_sec?: number;
  environment?: Record<string, string>;
  environment_file?: string;
  standard_output?: string;
  standard_error?: string;
  pid_file?: string;
  limit_nofile?: number;
  timeout_start_sec?: number;
  timeout_stop_sec?: number;
  kill_mode?: 'control-group' | 'process' | 'mixed' | 'none';
  private_tmp?: boolean;
  protect_system?: 'no' | 'full' | 'strict' | 'yes';
  protect_home?: boolean;
  read_write_paths?: string[];
  ambient_capabilities?: string;
  bind_paths?: string;
  memory_max?: string;
  memory_high?: string;
  tasks_max?: number;
  cpu_quota?: string;
  syslog_identifier?: string;
  after?: string[];
  wants?: string[];
  requires?: string[];
}

interface ManagedService {
  id: string;
  agent_id: string;
  name: string;
  label: string;
  description?: string;
  template: string;
  config: ServiceConfig;
  deploy_status: 'pending' | 'deployed' | 'deploying' | 'error';
  service_status?: 'active' | 'inactive' | 'unknown';
  enabled?: number;
  created_at: string;
  updated_at: string;
  agent_name?: string;
  agent_online?: boolean;
}

interface Agent {
  id: string; name: string; online: boolean;
}

interface DirectiveInfo {
  name: string;
  description: string;
  category: string;
  compatible?: string;
  warning?: string;
}

/* ─── Tooltip Component ──────────────────────────────────────────────────── */

function DirectiveTooltip({ info }: { info: DirectiveInfo }) {
  return (
    <span className="relative inline-flex group">
      <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full text-[9px] cursor-help shrink-0 ml-1"
        style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
        i
      </span>
      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-[100] pointer-events-none">
        <div className="rounded-lg p-2 text-xs" style={{ maxWidth: 'min(90vw, 440px)', background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: '0 4px 12px rgba(0,0,0,0.3)' }}>
          <div className="font-semibold mb-0.5" style={{ color: 'var(--accent)' }}>{info.name}</div>
          <p style={{ color: 'var(--text-secondary)', lineHeight: '1.4' }}>{info.description}</p>
          <div className="flex gap-1 mt-1 flex-wrap">
            <span className="badge" style={{ fontSize: 10 }}>{info.category}</span>
            {info.compatible && <span className="badge badge-blue" style={{ fontSize: 10 }}>Compat: {info.compatible}</span>}
          </div>
          {info.warning && (
            <p className="mt-1 text-[10px]" style={{ color: 'var(--yellow)' }}>⚠ {info.warning}</p>
          )}
        </div>
      </div>
    </span>
  );
}

/* ─── Helpers ────────────────────────────────────────────────────────────── */

const DI = (name: string, desc: string, cat: string, compatible?: string, warning?: string): DirectiveInfo => ({
  name, description: desc, category: cat, compatible, warning,
});

const TYPE_OPTIONS = [
  { value: 'simple', label: 'simple' },
  { value: 'forking', label: 'forking' },
  { value: 'oneshot', label: 'oneshot' },
  { value: 'notify', label: 'notify' },
  { value: 'dbus', label: 'dbus' },
];

const RESTART_OPTIONS = [
  { value: 'no', label: 'no' },
  { value: 'always', label: 'always' },
  { value: 'on-success', label: 'on-success' },
  { value: 'on-failure', label: 'on-failure' },
  { value: 'on-abnormal', label: 'on-abnormal' },
  { value: 'on-watchdog', label: 'on-watchdog' },
  { value: 'on-abort', label: 'on-abort' },
];

const KILL_MODE_OPTIONS = [
  { value: 'control-group', label: 'control-group' },
  { value: 'process', label: 'process' },
  { value: 'mixed', label: 'mixed' },
  { value: 'none', label: 'none' },
];

const PROTECT_SYSTEM_OPTIONS = [
  { value: 'no', label: 'no' },
  { value: 'full', label: 'full' },
  { value: 'strict', label: 'strict' },
  { value: 'yes', label: 'yes' },
];

const TEMPLATES: Record<string, (name: string) => Partial<ServiceConfig>> = {
  nodejs: (name) => ({
    type: 'simple', exec_start: `node /opt/${name}/index.js`,
    working_directory: `/opt/${name}`, restart: 'on-failure', private_tmp: true,
  }),
  python: (name) => ({
    type: 'simple', exec_start: '/usr/local/bin/uvicorn main:app --host 0.0.0.0 --port 8000',
    working_directory: `/opt/${name}`, restart: 'on-failure', user: 'www-data',
  }),
  go: (name) => ({
    type: 'simple', exec_start: `/opt/${name}/${name}`,
    working_directory: `/opt/${name}`, restart: 'always', user: 'www-data',
  }),
  docker: (name) => ({
    type: 'oneshot', exec_start: '/usr/bin/docker compose up -d',
    exec_stop: '/usr/bin/docker compose down',
    working_directory: `/opt/${name}`,
  }),
  custom: () => ({ type: 'simple', exec_start: '' }),
  java: (name) => ({
    type: 'simple', exec_start: `/usr/bin/java -jar /opt/${name}/${name}.jar`,
    working_directory: `/opt/${name}`, restart: 'on-failure', user: 'www-data',
    standard_output: 'journal', standard_error: 'journal',
  }),
};

const TEMPLATE_LABELS: Record<string, string> = {
  nodejs: 'Node.js App', python: 'Python FastAPI', go: 'Go Binary',
  docker: 'Docker Compose', java: 'Java Jar', custom: 'Custom',
};

const TEMPLATE_ORDER = ['nodejs', 'python', 'go', 'java', 'docker', 'custom'];

/** Sensible defaults for every field — one-click full form fill. */
const DEFAULTS: Partial<ServiceConfig> = {
  type: 'simple',
  restart: 'on-failure',
  restart_sec: 5,
  user: 'root',
  working_directory: '/opt/app',
  standard_output: 'journal',
  standard_error: 'journal',
  private_tmp: true,
  limit_nofile: 65536,
  kill_mode: 'mixed',
  timeout_start_sec: 30,
  timeout_stop_sec: 30,
};

function emptyConfig(): ServiceConfig {
  return { exec_start: '', type: 'simple' };
}

/* ─── Main Component ─────────────────────────────────────────────────────── */

export default function ServiceManagerPage() {
  const { toast } = useToast();
  const [services, setServices] = useState<ManagedService[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // Logs viewer
  const [logsTarget, setLogsTarget] = useState<string | null>(null);
  const [logsOutput, setLogsOutput] = useState('');
  const [logsLoading, setLogsLoading] = useState(false);

  // Form state
  const [formAgent, setFormAgent] = useState('');
  const [formName, setFormName] = useState('');
  const [formLabel, setFormLabel] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formTemplate, setFormTemplate] = useState('custom');
  const [config, setConfig] = useState<ServiceConfig>(emptyConfig());
  const [envPairs, setEnvPairs] = useState<{ key: string; value: string }[]>([]);

  /* ─── Data Fetching ─── */

  const fetchServices = useCallback(async () => {
    const data = await API.fetch('/api/managed-services');
    if (Array.isArray(data)) {
      setServices(data.map((s: any) => ({
        ...s,
        config: typeof s.config === 'string' ? (() => { try { return JSON.parse(s.config); } catch { return {}; } })() : (s.config || {}),
      })));
    }
  }, []);

  const fetchAgents = useCallback(async () => {
    const data = await API.fetch('/api/agents');
    if (Array.isArray(data)) setAgents(data);
  }, []);

  const loadAll = useCallback(async () => {
    await Promise.all([fetchServices(), fetchAgents()]);
  }, [fetchServices, fetchAgents]);

  useEffect(() => {
    loadAll()
      .then(() => setLoading(false))
      .catch(() => setLoading(false));
    const i = setInterval(loadAll, 15000);
    return () => clearInterval(i);
  }, [loadAll]);

  /* ─── Real runtime state (systemctl) per agent ─── */
  // key: agentId → unitName → { active, enable }
  const [runtime, setRuntime] = useState<Record<string, Record<string, { active: boolean; enable: boolean }>>>({});
  const unitName = (s: ManagedService) => s.name.startsWith('vpsguard-') ? s.name : 'vpsguard-' + s.name;

  const fetchRuntime = useCallback(async () => {
    const agentIds = [...new Set(services.map(s => s.agent_id))];
    for (const aid of agentIds) {
      const agent = agents.find(a => a.id === aid);
      if (!agent?.online) continue;
      try {
        const res = await API.fetch(`/api/agents/${aid}/services`);
        if (!res?.command_id) continue;
        let attempts = 0;
        const poll = setInterval(async () => {
          attempts++;
          try {
            const r = await API.fetch(`/api/commands/bulk?ids=${res.command_id}`);
            if (Array.isArray(r) && r.length > 0 && r[0].status === 'completed') {
              clearInterval(poll);
              try {
                const list = JSON.parse(r[0].output || '[]');
                if (Array.isArray(list)) {
                  const map: Record<string, { active: boolean; enable: boolean }> = {};
                  for (const s of list) if (s?.name?.startsWith('vpsguard-')) map[s.name] = { active: !!s.active, enable: !!s.enable };
                  setRuntime(prev => ({ ...prev, [aid]: map }));
                }
              } catch {}
            }
            if (attempts > 10) clearInterval(poll);
          } catch { if (attempts > 10) clearInterval(poll); }
        }, 1500);
      } catch {}
    }
  }, [services, agents]);

  useEffect(() => {
    if (services.length === 0) return;
    fetchRuntime();
    const i = setInterval(fetchRuntime, 20000);
    return () => clearInterval(i);
  }, [services.length, agents.length]);

  /* ─── Form Helpers ─── */

  const resetForm = (svc?: ManagedService) => {
    if (svc) {
      setFormAgent(svc.agent_id);
      setFormName(svc.name);
      setFormLabel(svc.label);
      setFormDescription(svc.description || '');
      setFormTemplate(svc.template);
      const parsedConfig = typeof svc.config === 'string'
        ? (() => { try { return JSON.parse(svc.config as unknown as string); } catch { return {}; } })()
        : (svc.config || {});
      setConfig({ ...emptyConfig(), ...parsedConfig });
      const env = (parsedConfig as ServiceConfig).environment || {};
      setEnvPairs(Object.entries(env).map(([k, v]) => ({ key: k, value: v as string })));
    } else {
      setFormAgent('');
      setFormName('');
      setFormLabel('');
      setFormDescription('');
      setFormTemplate('custom');
      setConfig(emptyConfig());
      setEnvPairs([]);
    }
  };

  const applyTemplate = (tmpl: string) => {
    setFormTemplate(tmpl);
    const gen = TEMPLATES[tmpl];
    if (gen) {
      const name = formName || 'myapp';
      const defaults = gen(name);
      setConfig({ ...emptyConfig(), ...defaults });
      setEnvPairs([]);
    }
  };

  const updateConfig = <K extends keyof ServiceConfig>(key: K, value: ServiceConfig[K]) => {
    setConfig(prev => ({ ...prev, [key]: value }));
  };

  /* ─── CRUD Actions ─── */

  const saveService = async () => {
    if (!formAgent || !formName.trim() || !config.exec_start.trim()) {
      toast('Agent, service name, and ExecStart are required', 'error');
      return;
    }
    const env: Record<string, string> = {};
    envPairs.filter(p => p.key.trim()).forEach(p => { env[p.key.trim()] = p.value; });
    const payload = {
      agent_id: formAgent,
      name: formName.trim(),
      label: formLabel.trim() || formName.trim(),
      description: formDescription,
      template: formTemplate,
      config: { ...config, ...(Object.keys(env).length > 0 ? { environment: env } : { environment: undefined }) },
    };
    if (editingId) {
      await API.fetch(`/api/managed-services/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Service updated', 'success');
    } else {
      await API.fetch('/api/managed-services', { method: 'POST', body: JSON.stringify(payload) });
      toast('Service created', 'success');
    }
    setShowForm(false);
    setEditingId(null);
    fetchServices();
  };

  const doAction = async (id: string, action: string) => {
    const key = `${id}:${action}`;
    setActionLoading(prev => ({ ...prev, [key]: true }));
    try {
      await API.fetch(`/api/managed-services/${id}/${action}`, { method: 'POST' });
      toast(`${action} sent`, 'success');
      fetchServices();
      // Give systemd a moment, then re-read real state
      setTimeout(fetchRuntime, 2500);
    } catch {
      toast(`${action} failed`, 'error');
    }
    setActionLoading(prev => ({ ...prev, [key]: false }));
  };

  const confirmDelete = async () => {
    if (!deleteConfirm) return;
    await API.fetch(`/api/managed-services/${deleteConfirm}`, { method: 'DELETE' });
    toast('Service deleted', 'success');
    setDeleteConfirm(null);
    fetchServices();
  };

  const openEdit = (svc: ManagedService) => {
    setEditingId(svc.id);
    resetForm(svc);
    setShowForm(true);
  };

  const openCreate = () => {
    setEditingId(null);
    resetForm();
    setShowForm(true);
  };

  /* ─── Logs Viewer ─── */

  const viewLogs = async (id: string) => {
    setLogsTarget(id);
    setLogsOutput('');
    setLogsLoading(true);
    try {
      const res = await API.fetch(`/api/managed-services/${id}/logs`);
      if (res?.command_id) {
        let attempts = 0;
        const poll = setInterval(async () => {
          attempts++;
          try {
            const cmdRes = await API.fetch(`/api/commands/bulk?ids=${res.command_id}`);
            if (Array.isArray(cmdRes) && cmdRes.length > 0 && cmdRes[0].status === 'completed') {
              setLogsOutput(cmdRes[0].output || '(no output)');
              clearInterval(poll);
              setLogsLoading(false);
            }
          } catch { /* ignore */ }
          if (attempts > 20) { clearInterval(poll); setLogsOutput('(poll timeout)'); setLogsLoading(false); }
        }, 1500);
      } else {
        setLogsOutput(JSON.stringify(res, null, 2));
        setLogsLoading(false);
      }
    } catch {
      setLogsOutput('(failed to fetch logs)');
      setLogsLoading(false);
    }
  };

  /* ─── Stats ─── */

  const totalSvc = services.length;
  const deployedSvc = services.filter(s => s.deploy_status === 'deployed').length;
  const agentIds = [...new Set(services.map(s => s.agent_id))].length;

  /* ─── Form Field Renderers ─── */

  const textField = (key: keyof ServiceConfig, label: string, info: DirectiveInfo, ph?: string) => (
    <div key={key} className="mb-2.5">
      <label className="text-xs block mb-1 flex items-center" style={{ color: 'var(--text-tertiary)' }}>
        {label}<DirectiveTooltip info={info} />
      </label>
      <input value={(config[key] ?? '') as string} onChange={e => updateConfig(key, e.target.value as any)}
        placeholder={ph} className="w-full text-sm font-mono" />
    </div>
  );

  const numberField = (key: keyof ServiceConfig, label: string, info: DirectiveInfo) => (
    <div key={key} className="mb-2.5">
      <label className="text-xs block mb-1 flex items-center" style={{ color: 'var(--text-tertiary)' }}>
        {label}<DirectiveTooltip info={info} />
      </label>
      <input type="number" value={(config[key] ?? '') as number} onChange={e => updateConfig(key, e.target.value ? Number(e.target.value) : undefined)}
        className="w-full text-sm font-mono" />
    </div>
  );

  const selectField = (key: keyof ServiceConfig, label: string, info: DirectiveInfo, options: { value: string; label: string }[]) => (
    <div key={key} className="mb-2.5">
      <label className="text-xs block mb-1 flex items-center" style={{ color: 'var(--text-tertiary)' }}>
        {label}<DirectiveTooltip info={info} />
      </label>
      <select value={(config[key] ?? '') as string} onChange={e => updateConfig(key, e.target.value as any)}
        className="w-full text-sm">
        <option value="">--</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );

  const toggleField = (key: keyof ServiceConfig, label: string, info: DirectiveInfo) => (
    <div key={key} className="mb-2.5 flex items-center gap-2">
      <input type="checkbox" id={`chk-${key}`} checked={!!config[key]} onChange={e => updateConfig(key, e.target.checked as any)}
        className="shrink-0" />
      <label htmlFor={`chk-${key}`} className="text-xs flex items-center" style={{ color: 'var(--text-tertiary)' }}>
        {label}<DirectiveTooltip info={info} />
      </label>
    </div>
  );

  const commaField = (key: keyof ServiceConfig, label: string, info: DirectiveInfo, ph?: string) => (
    <div key={key} className="mb-2.5">
      <label className="text-xs block mb-1 flex items-center" style={{ color: 'var(--text-tertiary)' }}>
        {label}<DirectiveTooltip info={info} />
      </label>
      <input value={((config[key] as string[]) ?? []).join(', ')} onChange={e => updateConfig(key, e.target.value.split(',').map(s => s.trim()).filter(Boolean) as any)}
        placeholder={ph} className="w-full text-sm font-mono" />
    </div>
  );

  /* ─── Render ─── */

  if (loading) return (
    <div>
      <div className="skeleton h-24 w-full mb-4" />
      <div className="skeleton h-64 w-full" />
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-semibold">Service Manager</h2>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Gestion de servicios systemd multi-agente
          </p>
        </div>
        <button onClick={openCreate} className="btn btn-primary">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z"/>
          </svg>
          Nuevo Servicio
        </button>
      </div>

      {/* Stats bar */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="card p-4 border-l-2" style={{ borderLeftColor: 'var(--accent)' }}>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Total Servicios</p>
          <p className="text-2xl font-semibold mt-1">{totalSvc}</p>
        </div>
        <div className="card p-4 border-l-2" style={{ borderLeftColor: 'var(--green)' }}>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Desplegados</p>
          <p className="text-2xl font-semibold mt-1" style={{ color: 'var(--green)' }}>{deployedSvc}</p>
        </div>
        <div className="card p-4 border-l-2" style={{ borderLeftColor: 'var(--yellow)' }}>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Servidores</p>
          <p className="text-2xl font-semibold mt-1">{agentIds}</p>
        </div>
      </div>

      {/* Service List */}
      {services.length === 0 ? (
        <div className="text-center py-16" style={{ color: 'var(--text-secondary)' }}>
          <p className="text-lg mb-2">No hay servicios gestionados.</p>
          <p className="text-sm">Crea tu primer servicio usando el boton "Nuevo Servicio".</p>
        </div>
      ) : (
        <div className="space-y-3">
          {services.map(s => {
            const al = actionLoading;
            const isBusy = (action: string) => al[`${s.id}:${action}`];
            // Real state from the agent (systemctl); null while unknown
            const rt = runtime[s.agent_id]?.[unitName(s)] ?? null;
            const isActive = rt ? rt.active : null;
            const isEnabled = rt ? rt.enable : (typeof s.enabled !== 'undefined' ? !!s.enabled : null);
            return (
              <div key={s.id} className="card p-4"
                style={{ borderLeft: `3px solid ${isActive === true ? 'var(--green)' : isActive === false ? 'var(--red)' : 'var(--yellow)'}` }}>
                {/* Card header */}
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      isActive === true ? 'bg-green-500' : isActive === false ? 'bg-red-500' : 'bg-yellow-500'
                    }`} title={isActive === null ? 'Estado desconocido' : isActive ? 'Servicio corriendo' : 'Servicio detenido'} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm truncate">{s.label || s.name}</span>
                        <code className="text-xs px-1.5 py-0.5 rounded font-mono" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                          {s.name}.service
                        </code>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                          {s.agent_name || s.agent_id}
                        </span>
                        <span className={`badge ${
                          s.template === 'custom' ? 'badge-yellow' : 'badge-blue'
                        }`}>{TEMPLATE_LABELS[s.template] || s.template}</span>
                        {/* Estado REAL del servicio en el VPS */}
                        {isActive !== null && (
                          <span className={`badge ${isActive ? 'badge-green' : 'badge-red'}`}>
                            {isActive ? '● corriendo' : '■ detenido'}
                          </span>
                        )}
                        <span className={`badge ${
                          s.deploy_status === 'deployed' ? 'badge-green' :
                          s.deploy_status === 'deploying' ? 'badge-yellow' :
                          s.deploy_status === 'pending' ? 'badge-yellow' : 'badge-red'
                        }`}>{s.deploy_status}</span>
                        {isEnabled !== null && (
                          <span className={`badge ${isEnabled ? 'badge-blue' : 'badge-yellow'}`}>
                            {isEnabled ? 'enabled' : 'disabled'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {/* Action buttons — colored by real state */}
                  <div className="flex gap-1 shrink-0 flex-wrap justify-end">
                    <button onClick={() => doAction(s.id, 'deploy')} disabled={isBusy('deploy')}
                      className="btn btn-sm btn-primary">Deploy</button>
                    <button onClick={() => doAction(s.id, 'start')} disabled={isBusy('start') || isActive === true}
                      className="btn btn-sm"
                      style={isActive === true ? { opacity: 0.35 } : { color: 'var(--green)', borderColor: 'var(--green)' }}
                      title={isActive === true ? 'Ya está corriendo' : 'Iniciar servicio'}>Start</button>
                    <button onClick={() => doAction(s.id, 'stop')} disabled={isBusy('stop') || isActive === false}
                      className={`btn btn-sm ${isActive !== false ? 'btn-danger' : ''}`}
                      style={isActive === false ? { opacity: 0.35 } : {}}
                      title={isActive === false ? 'Ya está detenido' : 'Detener servicio'}>Stop</button>
                    <button onClick={() => doAction(s.id, 'restart')} disabled={isBusy('restart')}
                      className="btn btn-sm"
                      style={isActive === true ? { color: 'var(--yellow)', borderColor: 'var(--yellow)' } : {}}
                      title="Reiniciar servicio">Restart</button>
                    <button onClick={() => doAction(s.id, 'enable')} disabled={isBusy('enable') || isEnabled === true}
                      className="btn btn-sm"
                      style={isEnabled === true ? { opacity: 0.35 } : { color: 'var(--green)' }}
                      title={isEnabled === true ? 'Ya inicia con el sistema' : 'Habilitar en el arranque'}>Enable</button>
                    <button onClick={() => doAction(s.id, 'disable')} disabled={isBusy('disable') || isEnabled === false}
                      className="btn btn-sm"
                      style={isEnabled === false ? { opacity: 0.35 } : { color: 'var(--yellow)' }}
                      title={isEnabled === false ? 'Ya está fuera del arranque' : 'Quitar del arranque'}>Disable</button>
                    <button onClick={() => viewLogs(s.id)} className="btn btn-sm">Logs</button>
                    <button onClick={() => openEdit(s)} className="btn btn-sm" style={{ color: 'var(--accent)' }}>Edit</button>
                    <button onClick={() => setDeleteConfirm(s.id)}
                      className="btn btn-sm btn-danger">Del</button>
                  </div>
                </div>
                {/* Config preview */}
                <div className="text-xs font-mono truncate" style={{ color: 'var(--text-secondary)' }}>
                  {s.config?.exec_start && <span>ExecStart: {s.config.exec_start}</span>}
                  {s.config?.type && <span className="ml-3">Type: {s.config.type}</span>}
                  {s.config?.restart && <span className="ml-3">Restart: {s.config.restart}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ─── Create / Edit Form Modal ─── */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-start justify-center z-50 pt-8 pb-8 overflow-y-auto"
          onClick={() => setShowForm(false)}>
          <div className="card p-6 w-[640px] max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}
            style={{ background: 'var(--surface)' }}>
            <h3 className="font-semibold mb-4">{editingId ? 'Editar Servicio' : 'Nuevo Servicio'}</h3>

            {/* Meta fields */}
            <div className="space-y-3 mb-5 pb-4 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Agente</label>
                <select value={formAgent} onChange={e => setFormAgent(e.target.value)} className="w-full text-sm">
                  <option value="">Seleccionar agente...</option>
                  {agents.map(a => (
                    <option key={a.id} value={a.id}>{a.online ? '● ' : '○ '}{a.name || a.id}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Nombre del servicio</label>
                  <input value={formName} onChange={e => setFormName(e.target.value)}
                    placeholder="ej: myapp (→ myapp.service)" className="w-full text-sm font-mono" />
                </div>
                <div>
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Label (visible)</label>
                  <input value={formLabel} onChange={e => setFormLabel(e.target.value)}
                    placeholder="Mi Aplicacion" className="w-full text-sm" />
                </div>
              </div>
              <div>
                <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Descripcion</label>
                <textarea value={formDescription} onChange={e => setFormDescription(e.target.value)}
                  rows={2} className="w-full text-sm" placeholder="Descripcion del servicio..." />
              </div>
              <div>
                <label className="text-xs block mb-1" style={{ color: 'var(--text-tertiary)' }}>Template</label>
                <div className="flex flex-wrap gap-1.5">
                  {TEMPLATE_ORDER.map(t => (
                    <button key={t} onClick={() => applyTemplate(t)}
                      className={`btn btn-sm ${formTemplate === t ? 'btn-primary' : ''}`}>
                      {TEMPLATE_LABELS[t]}
                    </button>
                  ))}
                  <button onClick={() => { setConfig(prev => ({ ...prev, ...DEFAULTS })); setFormTemplate('custom'); }}
                    className="btn btn-sm btn-primary" title="Rellena todos los campos con valores por defecto sensatos">
                    Rellenar Defaults
                  </button>
                </div>
              </div>
            </div>

            {/* Systemd config */}
            <div className="text-sm font-semibold mb-3" style={{ color: 'var(--text)' }}>Configuracion systemd</div>

            {/* ═══ REQUIRED ═══ */}
            <div className="mb-4">
              <div className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-secondary)' }}>
                ═══ REQUIRED ═══
              </div>
              <div className="card p-3 space-y-0" style={{ background: 'var(--bg)' }}>
                {textField('exec_start', 'ExecStart *', DI('ExecStart',
                  'Comando completo que systemd ejecutara para iniciar el servicio. Debe ser una ruta absoluta al ejecutable.',
                  'Requerido', undefined, 'Debe ser una ruta absoluta al ejecutable o comando completo'), '/usr/bin/myapp')}
                {selectField('type', 'Type', DI('Type',
                  'Define como systemd determina que el servicio esta activo. simple: el proceso principal se ejecuta en primer plano.',
                  'Requerido', 'notify, dbus, forking'), TYPE_OPTIONS)}
              </div>
            </div>

            {/* ═══ COMMON ═══ */}
            <div className="mb-4">
              <div className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-secondary)' }}>
                ═══ COMMON ═══
              </div>
              <div className="card p-3 space-y-0" style={{ background: 'var(--bg)' }}>
                {textField('description', 'Description', DI('Description', 'Breve descripcion del servicio para systemd.', 'Common'))}
                {textField('user', 'User', DI('User', 'Usuario del sistema bajo el cual se ejecutara el servicio.', 'Common'), 'www-data')}
                {textField('working_directory', 'WorkingDirectory', DI('WorkingDirectory',
                  'Directorio de trabajo del proceso. Equivalente a hacer cd antes de ejecutar.', 'Common'), '/opt/myapp')}
                {textField('restart_sec', 'RestartSec', DI('RestartSec',
                  'Tiempo en segundos a esperar antes de reintentar el reinicio.', 'Common'), '5')}
                {selectField('restart', 'Restart', DI('Restart',
                  'Politica de reinicio del servicio cuando falla o termina.', 'Common', 'on-failure, always'), RESTART_OPTIONS)}
                {commaField('after', 'After', DI('After',
                  'Nombres de unidades que deben iniciarse antes que este servicio (separados por coma).', 'Common'), 'network.target, mysql.service')}
                {textField('standard_output', 'StandardOutput', DI('StandardOutput',
                  'Destino del stdout del servicio (journal, syslog, null, inherit).', 'Common'), 'journal')}
                {textField('standard_error', 'StandardError', DI('StandardError',
                  'Destino del stderr del servicio.', 'Common'), 'journal')}
              </div>
            </div>

            {/* Environment Pairs */}
            <div className="mb-4">
              <div className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-secondary)' }}>
                ═══ ENVIRONMENT ═══
              </div>
              <div className="card p-3" style={{ background: 'var(--bg)' }}>
                {envPairs.map((pair, i) => (
                  <div key={i} className="flex gap-2 mb-1.5 items-center">
                    <input value={pair.key} onChange={e => {
                      const next = [...envPairs];
                      next[i] = { ...next[i], key: e.target.value };
                      setEnvPairs(next);
                    }} placeholder="KEY" className="flex-1 text-xs font-mono" />
                    <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>=</span>
                    <input value={pair.value} onChange={e => {
                      const next = [...envPairs];
                      next[i] = { ...next[i], value: e.target.value };
                      setEnvPairs(next);
                    }} placeholder="value" className="flex-1 text-xs font-mono" />
                    <button onClick={() => setEnvPairs(envPairs.filter((_, j) => j !== i))}
                      className="btn btn-sm shrink-0" style={{ color: 'var(--red)' }} title="Remove">x</button>
                  </div>
                ))}
                <button onClick={() => setEnvPairs([...envPairs, { key: '', value: '' }])}
                  className="btn btn-sm mt-1">+ Add Variable</button>
              </div>
            </div>

            {/* ═══ ADVANCED ═══ */}
            <div className="mb-4">
              <div className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-secondary)' }}>
                ═══ ADVANCED ═══
              </div>
              <div className="card p-3 grid grid-cols-2 gap-x-3 gap-y-0" style={{ background: 'var(--bg)' }}>
                {textField('exec_stop', 'ExecStop', DI('ExecStop', 'Comando para detener el servicio ordenadamente.', 'Advanced'), '/usr/bin/docker compose down')}
                {textField('exec_reload', 'ExecReload', DI('ExecReload', 'Comando para recargar la configuracion sin reiniciar.', 'Advanced'))}
                {textField('exec_start_pre', 'ExecStartPre', DI('ExecStartPre', 'Comando que se ejecuta ANTES de ExecStart.', 'Advanced'))}
                {textField('exec_start_post', 'ExecStartPost', DI('ExecStartPost', 'Comando que se ejecuta DESPUES de ExecStart.', 'Advanced'))}
                {numberField('timeout_start_sec', 'TimeoutStartSec', DI('TimeoutStartSec', 'Tiempo maximo en segundos para que el servicio inicie.', 'Advanced'))}
                {numberField('timeout_stop_sec', 'TimeoutStopSec', DI('TimeoutStopSec', 'Tiempo maximo en segundos para que el servicio se detenga.', 'Advanced'))}
                {selectField('kill_mode', 'KillMode', DI('KillMode', 'Como systemd mata los procesos del servicio.', 'Advanced', 'control-group, process'), KILL_MODE_OPTIONS)}
                {textField('pid_file', 'PIDFile', DI('PIDFile', 'Ruta al archivo PID usado por el servicio (type=forking).', 'Advanced'), '/var/run/myapp.pid')}
                {numberField('limit_nofile', 'LimitNOFILE', DI('LimitNOFILE', 'Numero maximo de archivos abiertos para el servicio.', 'Advanced'))}
                {textField('environment_file', 'EnvironmentFile', DI('EnvironmentFile', 'Ruta a un archivo con variables de entorno KEY=value.', 'Advanced'), '/etc/default/myapp')}
                {textField('syslog_identifier', 'SyslogIdentifier', DI('SyslogIdentifier', 'Identificador usado en los logs del servicio.', 'Advanced'), 'myapp')}
              </div>
            </div>

            {/* ═══ SECURITY ═══ */}
            <div className="mb-4">
              <div className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-secondary)' }}>
                ═══ SECURITY ═══
              </div>
              <div className="card p-3 grid grid-cols-2 gap-x-3 gap-y-0" style={{ background: 'var(--bg)' }}>
                {toggleField('private_tmp', 'PrivateTmp', DI('PrivateTmp',
                  'Aisla /tmp del servicio del resto del sistema.', 'Security'))}
                {toggleField('protect_home', 'ProtectHome', DI('ProtectHome',
                  'Niega el acceso a /home, /root y /run/user.', 'Security'))}
                {selectField('protect_system', 'ProtectSystem', DI('ProtectSystem',
                  'Nivel de proteccion del sistema de archivos.', 'Security', 'full, strict, yes'), PROTECT_SYSTEM_OPTIONS)}
                {commaField('read_write_paths', 'ReadWritePaths', DI('ReadWritePaths',
                  'Rutas con acceso de escritura cuando ProtectSystem esta activo (separadas por coma).', 'Security'), '/var/log/myapp')}
                {textField('ambient_capabilities', 'AmbientCapabilities', DI('AmbientCapabilities',
                  'Capacidades del nucleo (Linux capabilities) asignadas al servicio.', 'Security'), 'CAP_NET_BIND_SERVICE')}
                {textField('bind_paths', 'BindPaths', DI('BindPaths',
                  'Rutas del host montadas dentro del namespace del servicio.', 'Security'))}
              </div>
            </div>

            {/* ═══ RESOURCE ═══ */}
            <div className="mb-4">
              <div className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-secondary)' }}>
                ═══ RESOURCE ═══
              </div>
              <div className="card p-3 grid grid-cols-2 gap-x-3 gap-y-0" style={{ background: 'var(--bg)' }}>
                {textField('memory_max', 'MemoryMax', DI('MemoryMax',
                  'Limite maximo de memoria (K, M, G, T).', 'Resource'), '512M')}
                {textField('memory_high', 'MemoryHigh', DI('MemoryHigh',
                  'Limite de memoria "high" para control de presion (K, M, G, T).', 'Resource'), '384M')}
                {numberField('tasks_max', 'TasksMax', DI('TasksMax',
                  'Numero maximo de tareas/procesos del servicio.', 'Resource'))}
                {textField('cpu_quota', 'CPUQuota', DI('CPUQuota',
                  'Porcentaje maximo de CPU. Ej: 50% equivale a medio nucleo.', 'Resource'), '50%')}
              </div>
            </div>

            {/* Form actions */}
            <div className="flex gap-2 pt-3 border-t" style={{ borderColor: 'var(--border)' }}>
              <button onClick={saveService} className="btn btn-primary">
                {editingId ? 'Guardar Cambios' : 'Crear Servicio'}
              </button>
              <button onClick={() => { setShowForm(false); setEditingId(null); }} className="btn">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Delete Confirm Modal ─── */}
      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setDeleteConfirm(null)}>
          <div className="card p-6 w-96" onClick={e => e.stopPropagation()}>
            <h3 className="font-semibold mb-2">Eliminar Servicio</h3>
            <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
              Esta accion eliminara la configuracion del servicio. El servicio en si no se detendra en el agente.
            </p>
            <div className="flex gap-2">
              <button onClick={confirmDelete} className="btn btn-danger">Eliminar</button>
              <button onClick={() => setDeleteConfirm(null)} className="btn">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Logs Viewer Modal ─── */}
      {logsTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setLogsTarget(null)}>
          <div className="card p-6 w-[700px] max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}
            style={{ background: 'var(--surface)' }}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold">Logs del Servicio</h3>
              <button onClick={() => setLogsTarget(null)} className="btn btn-sm">Cerrar</button>
            </div>
            <div className="flex-1 overflow-auto min-h-0">
              {logsLoading ? (
                <div className="skeleton h-48 w-full" />
              ) : (
                <pre className="terminal p-3 max-h-96 overflow-auto whitespace-pre-wrap text-xs">{logsOutput || '(no output)'}</pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
