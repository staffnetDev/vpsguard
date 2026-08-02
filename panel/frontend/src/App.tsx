import { useState, useEffect, useCallback } from 'react';
import { useTheme } from './ThemeContext';
import { useToast } from './Toast';
import API from './api';
import MetricsCharts from './components/MetricsCharts';
import ServersList from './ServersList';
import Logs from './Logs';
import Tasks from './Tasks';
import MonitorPage from './Monitor';
import ServiceManagerPage from './ServiceManager';
import { getServiceCache, setServiceCache } from './servicesCache';

type Page = 'login' | 'dashboard' | 'servers' | 'vps-detail' | 'logs' | 'ssh-logs' | 'settings' | 'tasks' | 'monitor' | 'services-manager';

interface Agent {
  id: string; name: string; status: string; ip: string; os_info: string;
  online: boolean; cpu: number | null; ram_used: number | null; ram_total: number | null;
  disk_used: number | null; disk_total: number | null;
  net_rx_bytes: number | null; net_tx_bytes: number | null;
  uptime_seconds: number | null; services_status: string | null;
  last_heartbeat: string | null;
  agent_version: string | null;
}
interface Attack { ip: string; attempts: number; users: string; first_seen: string; last_seen: string; }

/* ─── MAIN APP ─────────────────────────────────────────────────────────── */
const PATH_MAP: Record<string, Page> = {
  '/dashboard': 'dashboard',
  '/servers': 'servers',
  '/logs': 'logs',
  '/tasks': 'tasks',
  '/ssh-logs': 'ssh-logs',
  '/monitor': 'monitor',
  '/services': 'services-manager',
  '/settings': 'settings',
};
// Reverse map: page → URL path
const PAGE_PATH: Partial<Record<Page, string>> = Object.fromEntries(
  Object.entries(PATH_MAP).map(([path, page]) => [page, path])
);

export default function App() {
  const [page, setPage] = useState<Page>('login');
  const [checking, setChecking] = useState(true);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const { theme, toggle: toggleTheme } = useTheme();

  const pageFromURL = (): { p: Page; agentId: string | null } => {
    const path = window.location.pathname;
    const match = path.match(/^\/vps\/(.+)/);
    if (match) return { p: 'vps-detail' as Page, agentId: match[1] };
    const found = PATH_MAP[path];
    return { p: found || 'servers', agentId: null };
  };

  // Verify auth on load (cookie is sent automatically)
  useEffect(() => {
    API.checkAuth().then(valid => {
      if (valid) {
        const { p, agentId } = pageFromURL();
        setPage(p);
        if (agentId) setSelectedAgent(agentId);
      }
      setChecking(false);
    });
  }, []);

  const navTo = (p: Page, agentId?: string | null) => {
    setPage(p);
    if (p === 'vps-detail' && agentId) {
      setSelectedAgent(agentId);
      window.history.replaceState(null, '', `/vps/${agentId}`);
    } else {
      if (p !== 'vps-detail') setSelectedAgent(null);
      window.history.replaceState(null, '', PAGE_PATH[p] || '/servers');
    }
  };

  if (checking) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
      <div className="text-center">
        <svg className="animate-spin mx-auto mb-3" width="24" height="24" viewBox="0 0 16 16" fill="currentColor" style={{ color: 'var(--accent)' }}>
          <path d="M8 2a6 6 0 1 0 6 6 6 6 0 0 0-6-6Zm0 1.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z"/>
        </svg>
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>Loading...</p>
      </div>
    </div>
  );
  if (page === 'login') return <Login onLogin={() => navTo('servers')} />;

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <div className="flex">
        {/* ── Sidebar ── */}
        <nav className="w-56 border-r shrink-0 h-screen sticky top-0 flex flex-col"
          style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
          <div className="p-4 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
            <div>
              <h1 className="text-base font-bold" style={{ color: 'var(--accent)' }}>VPSGuard</h1>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>Server Management</p>
            </div>
            <button onClick={toggleTheme} className="btn btn-sm" style={{ padding: '4px 8px', fontSize: 16, lineHeight: 1 }}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
              {theme === 'dark' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5"/>
                  <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                  <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
                </svg>
              )}
            </button>
          </div>

          <div className="flex-1 p-2 space-y-0.5">
            <NavItem icon={
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M2 2.75C2 1.784 2.784 1 3.75 1h2.5c.966 0 1.75.784 1.75 1.75v2.5c0 .966-.784 1.75-1.75 1.75h-2.5A1.75 1.75 0 0 1 2 5.25Zm7 0c0-.966.784-1.75 1.75-1.75h2.5c.966 0 1.75.784 1.75 1.75v2.5c0 .966-.784 1.75-1.75 1.75h-2.5A1.75 1.75 0 0 1 9 5.25Zm-7 7c0-.966.784-1.75 1.75-1.75h2.5c.966 0 1.75.784 1.75 1.75v2.5c0 .966-.784 1.75-1.75 1.75h-2.5A1.75 1.75 0 0 1 2 12.25Zm7 0c0-.966.784-1.75 1.75-1.75h2.5c.966 0 1.75.784 1.75 1.75v2.5c0 .966-.784 1.75-1.75 1.75h-2.5A1.75 1.75 0 0 1 9 12.25Z"/></svg>
            } label="Dashboard" active={page === 'dashboard'} onClick={() => navTo('dashboard')} />
            <NavItem icon={
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M1 2.75C1 1.784 1.784 1 2.75 1h10.5c.966 0 1.75.784 1.75 1.75v10.5c0 .966-.784 1.75-1.75 1.75H2.75A1.75 1.75 0 0 1 1 13.25Zm1.75-.25a.25.25 0 0 0-.25.25v10.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25V2.75a.25.25 0 0 0-.25-.25ZM6 6.75A.75.75 0 0 1 6.75 6h2.5a.75.75 0 0 1 0 1.5h-2.5A.75.75 0 0 1 6 6.75Zm0 3a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z"/></svg>
            } label="Servers" active={page === 'servers' || page === 'vps-detail'} onClick={() => navTo('servers')} />
            <NavItem icon={
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M9.5 1.5a.5.5 0 0 0-.5.5v10a.5.5 0 0 0 1 0V2a.5.5 0 0 0-.5-.5ZM5.5 4a.5.5 0 0 0-.5.5v8a.5.5 0 0 0 1 0v-8a.5.5 0 0 0-.5-.5Z"/><path d="M1.5 1A1.5 1.5 0 0 0 0 2.5v11A1.5 1.5 0 0 0 1.5 15h13a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 14.5 1ZM1 2.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5Z"/></svg>
            } label="Logs" active={page === 'logs'} onClick={() => navTo('logs')} />
            <NavItem icon={
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M2 2.75C2 1.784 2.784 1 3.75 1h2.5c.966 0 1.75.784 1.75 1.75v2.5c0 .966-.784 1.75-1.75 1.75h-2.5A1.75 1.75 0 0 1 2 5.25Zm7 0c0-.966.784-1.75 1.75-1.75h2.5c.966 0 1.75.784 1.75 1.75v2.5c0 .966-.784 1.75-1.75 1.75h-2.5A1.75 1.75 0 0 1 9 5.25Zm-7 7c0-.966.784-1.75 1.75-1.75h2.5c.966 0 1.75.784 1.75 1.75v2.5c0 .966-.784 1.75-1.75 1.75h-2.5A1.75 1.75 0 0 1 2 12.25Zm7 0c0-.966.784-1.75 1.75-1.75h2.5c.966 0 1.75.784 1.75 1.75v2.5c0 .966-.784 1.75-1.75 1.75h-2.5A1.75 1.75 0 0 1 9 12.25Z"/></svg>
            } label="Tasks" active={page === 'tasks'} onClick={() => navTo('tasks')} />
            <NavItem icon={
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path d="M2.5 1A1.5 1.5 0 0 0 1 2.5v11A1.5 1.5 0 0 0 2.5 15h11a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 13.5 1ZM2 2.5a.5.5 0 0 1 .5-.5h11a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5Zm5.75 2.5A.75.75 0 0 1 8.5 5.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 7.75 4.5Zm-.25 6.25a1 1 0 1 1 2 0 1 1 0 0 1-2 0Z"/>
              </svg>
            } label="Monitor" active={page === 'monitor'} onClick={() => navTo('monitor')} />
            <NavItem icon={
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path d="M9.5 1.5a.5.5 0 0 0-.5.5v10a.5.5 0 0 0 1 0V2a.5.5 0 0 0-.5-.5ZM5.5 4a.5.5 0 0 0-.5.5v8a.5.5 0 0 0 1 0v-8a.5.5 0 0 0-.5-.5Z"/><path d="M1.5 1A1.5 1.5 0 0 0 0 2.5v11A1.5 1.5 0 0 0 1.5 15h13a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 14.5 1ZM1 2.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5Z"/>
              </svg>
            } label="Services" active={page === 'services-manager'} onClick={() => navTo('services-manager')} />
            <NavItem icon={
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path d="m11.28 3.22 1.5 1.5a.75.75 0 0 1 0 1.06l-6.5 6.5a.75.75 0 0 1-.53.22H4a.75.75 0 0 1-.75-.75v-1.75c0-.199.079-.39.22-.53l6.5-6.5a.75.75 0 0 1 1.06 0ZM10.5 5.44 5.44 10.5H5v-.44L10.06 5l.44.44Z"/>
              </svg>
            } label="Settings" active={page === 'settings'} onClick={() => navTo('settings')} />
          </div>

          <div className="p-2 border-t" style={{ borderColor: 'var(--border-light)' }}>
            <button onClick={async () => {
              API.token = '';
              try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }); } catch {}
              window.location.href = '/';
            }}
              className="nav-item w-full">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path d="M2 2.75C2 1.784 2.784 1 3.75 1h2.5a.75.75 0 0 1 0 1.5h-2.5a.25.25 0 0 0-.25.25v10.5c0 .138.112.25.25.25h2.5a.75.75 0 0 1 0 1.5h-2.5A1.75 1.75 0 0 1 2 13.25ZM12.44 8.75H6.75a.75.75 0 0 1 0-1.5h5.69L10.72 5.53a.75.75 0 0 1 1.06-1.06l3 3a.75.75 0 0 1 0 1.06l-3 3a.75.75 0 1 1-1.06-1.06l1.72-1.72Z"/>
              </svg>
              Logout
            </button>
          </div>
        </nav>

        {/* ── Main Content ── */}
        <main className="flex-1 p-6 overflow-auto" style={{ maxHeight: '100vh' }}>
          {page === 'dashboard' && <Dashboard onSelect={(id) => navTo('vps-detail', id)} />}
          {page === 'servers' && <ServersList onSelect={(id) => navTo('vps-detail', id)} />}
          {page === 'vps-detail' && selectedAgent && <VPSDetail agentId={selectedAgent} onBack={() => setPage('servers')} />}
          {page === 'logs' && <Logs />}
          {page === 'tasks' && <Tasks />}
          {page === 'ssh-logs' && <SSHLogs />}
          {page === 'monitor' && <MonitorPage />}
          {page === 'services-manager' && <ServiceManagerPage />}
          {page === 'settings' && <Settings />}
        </main>
      </div>
    </div>
  );
}

function NavItem({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`nav-item w-full ${active ? 'active' : ''}`}>
      {icon}
      {label}
    </button>
  );
}

/* ─── LOGIN ────────────────────────────────────────────────────────────── */
function Login({ onLogin }: { onLogin: () => void }) {
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  // Password recovery via Telegram
  const [recovery, setRecovery] = useState(false);
  const [recoverySent, setRecoverySent] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryPass, setRecoveryPass] = useState('');
  const [recoveryMsg, setRecoveryMsg] = useState('');

  const requestRecovery = async () => {
    setLoading(true); setErr(''); setRecoveryMsg('');
    const data = await API.fetch('/api/auth/recovery/request', { method: 'POST', body: JSON.stringify({}) });
    setRecoverySent(true);
    setRecoveryMsg(data?.message ? 'Si el bot de Telegram está configurado, te llegó un código al chat.' : (data?.error || ''));
    setLoading(false);
  };

  const doRecoveryReset = async () => {
    if (recoveryCode.length < 6 || recoveryPass.length < 6) {
      setErr('Código de 6 dígitos y contraseña de mínimo 6 caracteres'); return;
    }
    setLoading(true); setErr('');
    const data = await API.fetch('/api/auth/recovery/reset', {
      method: 'POST', body: JSON.stringify({ code: recoveryCode, new_password: recoveryPass }),
    });
    if (data?.success) {
      setRecovery(false); setRecoverySent(false); setRecoveryCode(''); setRecoveryPass('');
      setRecoveryMsg(''); setErr('');
      setPass('');
      alert('Contraseña restablecida. Inicia sesión con la nueva contraseña.');
    } else {
      setErr(data?.error || 'No se pudo restablecer');
    }
    setLoading(false);
  };

  if (recovery) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
        <div className="card p-8 w-96">
          <div className="text-center mb-6">
            <h1 className="text-xl font-bold" style={{ color: 'var(--accent)' }}>VPSGuard</h1>
            <p className="text-sm mt-1" style={{ color: 'var(--text-tertiary)' }}>Recuperar contraseña</p>
          </div>
          {!recoverySent ? (
            <>
              <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
                Se enviará un código de un solo uso al chat de Telegram registrado con el bot (el que hizo /start).
              </p>
              <button onClick={requestRecovery} disabled={loading}
                className="btn btn-primary w-full justify-center">{loading ? 'Enviando...' : 'Enviar código al bot'}</button>
            </>
          ) : (
            <>
              {recoveryMsg && <p className="text-sm mb-3" style={{ color: 'var(--text-secondary)' }}>{recoveryMsg}</p>}
              <input type="text" inputMode="numeric" placeholder="Código (6 dígitos)" value={recoveryCode}
                onChange={e => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full mb-3 text-sm text-center font-mono text-xl tracking-widest" />
              <input type="password" placeholder="Nueva contraseña" value={recoveryPass}
                onChange={e => setRecoveryPass(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && doRecoveryReset()}
                className="w-full mb-3 text-sm" />
              {err && <p className="text-sm mb-2" style={{ color: 'var(--red)' }}>{err}</p>}
              <button onClick={doRecoveryReset} disabled={loading || recoveryCode.length < 6}
                className="btn btn-primary w-full justify-center">{loading ? 'Verificando...' : 'Cambiar contraseña'}</button>
              <button onClick={requestRecovery} disabled={loading} className="btn w-full justify-center mt-2">Reenviar código</button>
            </>
          )}
          <button onClick={() => { setRecovery(false); setRecoverySent(false); setErr(''); }}
            className="btn w-full justify-center mt-2">Volver al login</button>
        </div>
      </div>
    );
  }

  const doLogin = async () => {
    setLoading(true); setErr('');
    const data = await API.fetch('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: user, password: pass }) });
    if (data?.token) { API.token = data.token; onLogin(); }
    else if (data?.require_2fa) { setTempToken(data.temp_token); }
    else setErr(data?.error || 'Login failed');
    setLoading(false);
  };

  const verify2FA = async () => {
    setLoading(true); setErr('');
    const data = await API.fetch('/api/auth/totp/verify-login', {
      method: 'POST', body: JSON.stringify({ temp_token: tempToken, code: totpCode }),
    });
    if (data?.token) { API.token = data.token; onLogin(); }
    else setErr(data?.error || 'Invalid code');
    setLoading(false);
  };

  if (tempToken) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
        <div className="card p-8 w-96">
          <div className="text-center mb-6">
            <h1 className="text-xl font-bold" style={{ color: 'var(--accent)' }}>VPSGuard</h1>
            <p className="text-sm mt-1" style={{ color: 'var(--text-tertiary)' }}>Two-Factor Authentication</p>
          </div>
          <p className="text-sm mb-3 text-center" style={{ color: 'var(--text-secondary)' }}>Enter the code from your authenticator app</p>
          <input type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" value={totpCode}
            onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            onKeyDown={e => e.key === 'Enter' && verify2FA()}
            className="w-full mb-3 text-sm text-center text-2xl tracking-widest font-mono" style={{ letterSpacing: '0.5em' }} />
          {err && <p className="text-sm mb-2 text-center" style={{ color: 'var(--red)' }}>{err}</p>}
          <button onClick={verify2FA} disabled={loading || totpCode.length < 6}
            className="btn btn-primary w-full justify-center">{loading ? 'Verifying...' : 'Verify'}</button>
          <button onClick={() => { setTempToken(null); setTotpCode(''); }} className="btn w-full justify-center mt-2">Back to login</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
      <div className="card p-8 w-96">
        <div className="text-center mb-6">
          <h1 className="text-xl font-bold" style={{ color: 'var(--accent)' }}>VPSGuard</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--text-tertiary)' }}>Server Management Panel</p>
        </div>
        <input placeholder="Username" value={user} onChange={e => setUser(e.target.value)}
          className="w-full mb-3 text-sm" />
        <input type="password" placeholder="Password" value={pass} onChange={e => setPass(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && doLogin()}
          className="w-full mb-3 text-sm" />
        {err && <p className="text-sm mb-2" style={{ color: 'var(--red)' }}>{err}</p>}
        <button onClick={doLogin} disabled={loading}
          className="btn btn-primary w-full justify-center">{loading ? 'Signing in...' : 'Sign in'}</button>
        <button onClick={() => { setRecovery(true); setErr(''); }}
          className="w-full text-center text-xs mt-3 hover:underline"
          style={{ color: 'var(--text-tertiary)', background: 'none', border: 'none', cursor: 'pointer' }}>
          ¿Olvidaste tu contraseña? Recuperar por Telegram
        </button>
      </div>
    </div>
  );
}

/* ─── DASHBOARD ────────────────────────────────────────────────────────── */
function Dashboard({ onSelect }: { onSelect: (id: string) => void }) {
  const { toast } = useToast();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [attacks, setAttacks] = useState<Attack[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const [newIp, setNewIp] = useState('');
  const [showAgentDL, setShowAgentDL] = useState(false);
  const [agentArch, setAgentArch] = useState<'amd64' | 'arm64'>('amd64');
  const [configuredUrl, setConfiguredUrl] = useState('');

  const fetch = useCallback(async () => {
    try {
      const data = await API.fetch('/api/agents');
      if (data && !data.error) setAgents(data);
    } catch {}
    setLoading(false);
  }, []);
  useEffect(() => { fetch(); const i = setInterval(fetch, 5000); return () => clearInterval(i); }, [fetch]);
  useEffect(() => { API.fetch('/api/ssh-logs/attacks').then(data => { if (Array.isArray(data)) setAttacks(data); }); }, []);
  useEffect(() => { API.fetch('/api/settings/panel-url').then(d => { if (d?.panel_url) setConfiguredUrl(d.panel_url); }).catch(() => {}); }, []);

  const add = async () => {
    if (!newId.trim()) return;
    const res = await API.fetch('/api/agents', { method: 'POST', body: JSON.stringify({ id: newId, name: newName || newId, ip: newIp }) });
    if (res?.token) toast(`Created! Token: ${res.token}`, 'success');
    setShowAdd(false); setNewId(''); setNewName(''); setNewIp(''); fetch();
  };

  if (loading) return (
    <div className="grid grid-cols-4 gap-4 mb-6">
      {[1,2,3,4].map(i => <div key={i} className="skeleton h-24" />)}
    </div>
  );

  const online = agents.filter(a => a.online).length;
  const totalAttacks = Array.isArray(attacks) ? attacks.reduce((a, b) => a + b.attempts, 0) : 0;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div><h2 className="text-lg font-semibold">Dashboard</h2></div>
        <div className="flex gap-2">
          <button className="btn" onClick={() => setShowAgentDL(true)}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1a.75.75 0 0 1 .75.75v6.44l1.72-1.72a.75.75 0 1 1 1.06 1.06l-3 3a.75.75 0 0 1-1.06 0l-3-3a.75.75 0 1 1 1.06-1.06l1.72 1.72V1.75A.75.75 0 0 1 8 1ZM2.5 10a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 0 .75.75h8a.75.75 0 0 0 .75-.75v-1.5a.75.75 0 0 1 1.5 0v1.5A2.25 2.25 0 0 1 12 14.5H4A2.25 2.25 0 0 1 1.75 12.25v-1.5A.75.75 0 0 1 2.5 10Z"/></svg>
            Agent
          </button>
          <button className="btn btn-primary" onClick={() => setShowAdd(true)}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z"/></svg>
            Add Server
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        <div className="card p-4 border-l-2" style={{ borderLeftColor: 'var(--accent)' }}>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Total Servers</p>
          <p className="text-2xl font-semibold mt-1">{agents.length}</p>
        </div>
        <div className="card p-4 border-l-2" style={{ borderLeftColor: 'var(--green)' }}>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Online</p>
          <p className="text-2xl font-semibold mt-1" style={{ color: 'var(--green)' }}>{online}</p>
        </div>
        <div className="card p-4 border-l-2" style={{ borderLeftColor: online < agents.length ? 'var(--red)' : 'var(--text-secondary)' }}>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Offline</p>
          <p className="text-2xl font-semibold mt-1" style={{ color: agents.length - online > 0 ? 'var(--red)' : undefined }}>{agents.length - online}</p>
        </div>
        <div className="card p-4 border-l-2" style={{ borderLeftColor: 'var(--yellow)' }}>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>SSH Attacks</p>
          <p className="text-2xl font-semibold mt-1" style={{ color: 'var(--yellow)' }}>{totalAttacks}</p>
        </div>
      </div>

      {/* Agent cards grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {agents.map(a => (
          <div key={a.id} className="card p-4" onClick={() => onSelect(a.id)}
            style={{ borderLeft: `3px solid ${a.online ? 'var(--green)' : 'var(--red)'}`, cursor: 'pointer' }}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-sm hover:text-[var(--accent)]">{a.name || a.id}</h3>
              <span className={`badge ${a.online ? 'badge-green' : 'badge-red'}`}>{a.online ? 'Online' : 'Offline'}</span>
            </div>
            <div className="flex gap-1 mb-3 flex-wrap">
              {(() => {
                const watchKey = 'vpsguard-watch-' + a.id;
                let watched: string[] = [];
                try { const stored = localStorage.getItem(watchKey); if (stored) { const p = JSON.parse(stored); if (Array.isArray(p) && p.length > 0) watched = p; } } catch {}
                if (watched.length === 0) watched = ['sshd', 'x-ui'];
                // Merge heartbeat services_status + shared cache for accurate status
                let parsed: any[] = [];
                try { parsed = a.services_status ? JSON.parse(a.services_status) : []; if (!Array.isArray(parsed)) parsed = []; } catch { parsed = []; }
                const cached = getServiceCache(a.id);
                if (cached) {
                  // Merge: cached takes priority, but keep any services only in heartbeat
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
            <div className="space-y-2">
              <MiniBar label="CPU" value={a.cpu ?? 0} max={100} color="var(--accent)" />
              <MiniBar label="RAM" value={a.ram_total ? (a.ram_used! / a.ram_total) * 100 : 0} max={100} color="var(--green)" />
              <MiniBar label="Disk" value={a.disk_total ? (a.disk_used! / a.disk_total) * 100 : 0} max={100} color="var(--yellow)" />
            </div>
          </div>
        ))}
        {agents.length === 0 && (
          <div className="col-span-3 text-center py-16" style={{ color: 'var(--text-secondary)' }}>
            No servers yet. Click "Add Server" to get started.
          </div>
        )}
      </div>

      {/* Add modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowAdd(false)}>
          <div className="card p-6 w-96" onClick={e => e.stopPropagation()}>
            <h3 className="font-semibold mb-4">Add Server</h3>
            <input placeholder="ID (ej: vps-miami)" value={newId} onChange={e => setNewId(e.target.value)} className="w-full mb-2 text-sm" autoFocus />
            <input placeholder="Name" value={newName} onChange={e => setNewName(e.target.value)} className="w-full mb-2 text-sm" />
            <input placeholder="IP" value={newIp} onChange={e => setNewIp(e.target.value)} className="w-full mb-4 text-sm" onKeyDown={e => e.key === 'Enter' && add()} />
            <div className="flex gap-2">
              <button className="btn btn-primary" onClick={add}>Create</button>
              <button className="btn" onClick={() => setShowAdd(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Agent download modal */}
      {showAgentDL && (() => {
        const baseUrl = configuredUrl || window.location.origin;
        const dlUrl = `${baseUrl}/api/agents/download?arch=${agentArch}`;
        const curlCmd = `curl -L ${dlUrl} -o vpsguard-agent && chmod +x vpsguard-agent`;
        const wgetCmd = `wget ${dlUrl} -O vpsguard-agent && chmod +x vpsguard-agent`;
        return (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowAgentDL(false)}>
            <div className="card p-6 w-[480px]" onClick={e => e.stopPropagation()}>
              <h3 className="font-semibold mb-4">Download Agent Binary</h3>
              <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
                Copy and paste the command below into your VPS terminal to download the agent binary.
              </p>
              <div className="flex gap-2 mb-4">
                <button
                  onClick={() => setAgentArch('amd64')}
                  className={`btn btn-sm ${agentArch === 'amd64' ? 'btn-primary' : ''}`}>amd64</button>
                <button
                  onClick={() => setAgentArch('arm64')}
                  className={`btn btn-sm ${agentArch === 'arm64' ? 'btn-primary' : ''}`}>arm64</button>
              </div>
              <div className="space-y-3">
                <div>
                  <span className="text-xs font-medium mb-1 block" style={{ color: 'var(--text-secondary)' }}>curl</span>
                  <div className="terminal p-3 text-xs whitespace-pre-wrap break-all relative"
                    onClick={() => { navigator.clipboard.writeText(curlCmd); toast('Copied!', 'success'); }}>
                    {curlCmd}
                  </div>
                </div>
                <div>
                  <span className="text-xs font-medium mb-1 block" style={{ color: 'var(--text-secondary)' }}>wget</span>
                  <div className="terminal p-3 text-xs whitespace-pre-wrap break-all relative"
                    onClick={() => { navigator.clipboard.writeText(wgetCmd); toast('Copied!', 'success'); }}>
                    {wgetCmd}
                  </div>
                </div>
              </div>
              <p className="text-xs mt-4" style={{ color: 'var(--text-tertiary)' }}>
                After downloading, deploy with: <code className="badge">agent:register &lt;TOKEN&gt; &lt;PANEL_URL&gt;</code>
              </p>
              <button className="btn mt-4 w-full justify-center" onClick={() => setShowAgentDL(false)}>Close</button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function MiniBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = Math.min((value / max) * 100, 100);
  return (
    <div>
      <div className="flex justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
        <span>{label}</span><span>{pct.toFixed(1)}%</span>
      </div>
      <div className="h-1 rounded-full mt-0.5 overflow-hidden" style={{ background: 'var(--border-light)' }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

/* ─── VPS DETAIL ───────────────────────────────────────────────────────── */
const VPS_TABS = ['info', 'services', 'xray', 'firewall', 'install'] as const;
type VPSTab = typeof VPS_TABS[number];

function VPSDetail({ agentId, onBack }: { agentId: string; onBack: () => void }) {
  const [tab, setTab] = useState<VPSTab>(() => {
    const h = window.location.hash.slice(1) as VPSTab;
    return VPS_TABS.includes(h) ? h : 'info';
  });
  const changeTab = (t: VPSTab) => {
    setTab(t);
    window.history.replaceState(null, '', `/vps/${agentId}#${t}`);
  };
  const [agent, setAgent] = useState<Agent | null>(null);
  const [commands, setCommands] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [cmdInput, setCmdInput] = useState('');
  const [cmdOutput, setCmdOutput] = useState('');
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editIp, setEditIp] = useState('');
  const [uninstalling, setUninstalling] = useState(false);

  useEffect(() => {
    API.fetch(`/api/agents/${agentId}`).then(setAgent);
    API.fetch(`/api/agents/${agentId}/commands?limit=20`).then(setCommands);
    API.fetch(`/api/agents/${agentId}/metrics`).then(setMetrics);
  }, [agentId]);

  const sendCmd = async () => {
    if (!cmdInput.trim()) return;
    setSending(true); setCmdOutput('');
    const data = await API.fetch(`/api/agents/${agentId}/command`, { method: 'POST', body: JSON.stringify({ command: cmdInput.trim() }) });
    setCmdOutput(JSON.stringify(data, null, 2));
    API.fetch(`/api/agents/${agentId}/commands?limit=20`).then(setCommands);
    setSending(false);
  };

  const saveEdit = async () => {
    await API.fetch(`/api/agents/${agentId}`, { method: 'PUT', body: JSON.stringify({ name: editName, ip: editIp }) });
    setEditing(false);
    API.fetch(`/api/agents/${agentId}`).then(setAgent);
  };

  const uninstallAgent = async () => {
    if (!confirm('Uninstall VPSGuard agent from this VPS?\n\nThis will stop the service, remove the binary, and delete all config files.\nThis cannot be undone.')) return;
    setUninstalling(true);
    await API.fetch(`/api/agents/${agentId}/command`, { method: 'POST', body: JSON.stringify({ command: 'agent:uninstall' }) });
    onBack();
  };

  if (!agent) return <div className="skeleton h-64 w-full" />;

  return (
    <div>
      <button onClick={onBack} className="btn btn-sm mb-4">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M7.78 12.53a.75.75 0 0 1-1.06 0L2.47 8.28a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 1.06L4.81 7h8.44a.75.75 0 0 1 0 1.5H4.81l2.97 2.97a.75.75 0 0 1 0 1.06Z"/></svg>
        Back
      </button>

      {/* Header card */}
      <div className="card p-5 mb-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-semibold">{agent.name || agent.id}</h2>
            <span className={`badge ${agent.online ? 'badge-green' : 'badge-red'}`}>{agent.online ? 'Online' : 'Offline'}</span>
            {agent.agent_version && <span className="badge" style={{ background: 'var(--border-light)', color: 'var(--text-secondary)' }}>v{agent.agent_version}</span>}
          </div>
          <div className="flex gap-2">
            <button onClick={() => { setEditing(!editing); setEditName(agent.name); setEditIp(agent.ip); }}
              className="btn btn-sm" title="Edit">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Zm.176 4.823L9.75 4.81l-6.286 6.287a.253.253 0 0 0-.064.108l-.558 1.953 1.953-.558a.253.253 0 0 0 .108-.064Zm1.238-3.763a.25.25 0 0 0-.354 0l-.44.44 1.176 1.176.44-.44a.25.25 0 0 0 0-.354Z"/></svg>
              Edit
            </button>
            <button onClick={uninstallAgent} disabled={uninstalling} className="btn btn-sm btn-danger" title="Uninstall agent from this VPS">{uninstalling ? 'Removing...' : 'Uninstall'}</button>
          </div>
        </div>

        {editing ? (
          <div className="flex gap-2 mb-3">
            <input value={editName} onChange={e => setEditName(e.target.value)} className="text-sm flex-1" />
            <input value={editIp} onChange={e => setEditIp(e.target.value)} className="text-sm flex-1" />
            <button className="btn btn-sm btn-primary" onClick={saveEdit}>Save</button>
            <button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm mb-3">
            <div><span style={{ color: 'var(--text-secondary)' }}>ID</span><br/>{agent.id}</div>
            <div><span style={{ color: 'var(--text-secondary)' }}>IP</span><br/>{agent.ip || '-'}</div>
            <div><span style={{ color: 'var(--text-secondary)' }}>Version</span><br/>{agent.agent_version || '-'}</div>
            <div><span style={{ color: 'var(--text-secondary)' }}>Last Seen</span><br/>{agent.last_heartbeat ? new Date(agent.last_heartbeat).toLocaleString() : 'Never'}</div>
            <div><span style={{ color: 'var(--text-secondary)' }}>Uptime</span><br/>{agent.uptime_seconds ? formatUptime(agent.uptime_seconds) : '-'}</div>
          </div>
        )}

        {/* Custom watched services */}
        <div className="flex gap-2 mb-3 flex-wrap items-center">
          <WatchedServices agentId={agentId} services_status={agent.services_status} />
        </div>

        {/* Resource bars */}
        <div className="grid grid-cols-3 gap-4 text-sm">
          <div><div className="flex justify-between mb-1" style={{ color: 'var(--text-secondary)' }}><span>CPU</span><span>{(agent.cpu ?? 0).toFixed(1)}%</span></div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--border-light)' }}>
              <div className="h-full rounded-full" style={{ width: `${Math.min(agent.cpu ?? 0, 100)}%`, background: 'var(--accent)' }} /></div></div>
          <div><div className="flex justify-between mb-1" style={{ color: 'var(--text-secondary)' }}><span>RAM</span><span>{agent.ram_total ? `${((agent.ram_used! / agent.ram_total) * 100).toFixed(1)}%` : '-'}</span></div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--border-light)' }}>
              <div className="h-full rounded-full" style={{ width: `${agent.ram_total ? Math.min((agent.ram_used! / agent.ram_total) * 100, 100) : 0}%`, background: 'var(--green)' }} /></div></div>
          <div><div className="flex justify-between mb-1" style={{ color: 'var(--text-secondary)' }}><span>Disk</span><span>{agent.disk_total ? `${((agent.disk_used! / agent.disk_total) * 100).toFixed(1)}%` : '-'}</span></div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--border-light)' }}>
              <div className="h-full rounded-full" style={{ width: `${agent.disk_total ? Math.min((agent.disk_used! / agent.disk_total) * 100, 100) : 0}%`, background: 'var(--yellow)' }} /></div></div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-0 mb-0 border-b" style={{ borderColor: 'var(--border)' }}>
        {(['info', 'services', 'xray', 'firewall', 'install'] as const).map(t => (
          <button key={t} onClick={() => changeTab(t)}
            className="px-4 py-2.5 text-sm font-medium transition-colors"
            style={{
              color: tab === t ? 'var(--accent)' : 'var(--text-secondary)',
              borderBottom: tab === t ? `2px solid var(--accent)` : '2px solid transparent',
              marginBottom: -1,
            }}>
            {t === 'info' ? '💻 Terminal' : t === 'services' ? '⚙️ Services' : t === 'xray' ? '📡 Xray' : t === 'firewall' ? '🔥 Firewall' : '📦 Install'}
          </button>
        ))}
      </div>

      {tab === 'info' && (
        <div className="mt-4 space-y-4">
          <MetricsCharts metrics={metrics} />

          {/* Terminal */}
          <div className="card p-4">
            <h3 className="font-semibold mb-3">Terminal</h3>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {(JSON.parse(localStorage.getItem('vpsguard-quick-cmds') || 'null') || ['restart-xui','restart-vps','status-xui','exec:uptime','exec:df -h','exec:free -m','xray:info','firewall:status']).map((c: string) => (
                <div key={c} className="flex items-center gap-0.5 group">
                  <button onClick={() => setCmdInput(c)} className="btn btn-sm">{c}</button>
                  <button onClick={() => {
                    const cmds = JSON.parse(localStorage.getItem('vpsguard-quick-cmds') || 'null') || ['restart-xui','restart-vps','status-xui','exec:uptime','exec:df -h','exec:free -m','xray:info','firewall:status'];
                    localStorage.setItem('vpsguard-quick-cmds', JSON.stringify(cmds.filter((x: string) => x !== c)));
                    window.location.reload();
                  }} className="text-[var(--text-tertiary)] hover:text-[var(--red)] text-xs opacity-0 group-hover:opacity-100 transition-opacity" title="Remove">&#x2715;</button>
                </div>
              ))}
              <div className="relative">
                <button onClick={() => {
                  const name = prompt('Command name (ej: exec:systemctl status nginx):');
                  if (name && name.trim()) {
                    const cmds = JSON.parse(localStorage.getItem('vpsguard-quick-cmds') || 'null') || ['restart-xui','restart-vps','status-xui','exec:uptime','exec:df -h','exec:free -m','xray:info','firewall:status'];
                    if (!cmds.includes(name.trim())) {
                      cmds.push(name.trim());
                      localStorage.setItem('vpsguard-quick-cmds', JSON.stringify(cmds));
                      window.location.reload();
                    }
                  }
                }} className="btn btn-sm text-[var(--accent)]" title="Add command">+ Add</button>
              </div>
            </div>
            <div className="flex gap-2 mb-3">
              <input value={cmdInput} onChange={e => setCmdInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendCmd()}
                placeholder="Type a command..."
                className="flex-1 text-sm font-mono" />
              <button onClick={sendCmd} disabled={sending} className="btn btn-primary">
                {sending ? (
                  <svg className="animate-spin" width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2a6 6 0 1 0 6 6 6 6 0 0 0-6-6Zm0 1.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z"/></svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M2.32 2.077A.25.25 0 0 0 2 2.307v11.386a.25.25 0 0 0 .32.23l12-5.193a.25.25 0 0 0 0-.46l-12-5.193Z"/></svg>
                )}
                {sending ? ' Running...' : ' Run'}
              </button>
            </div>
            {cmdOutput && (
              <div className="terminal p-3 max-h-60 overflow-auto whitespace-pre-wrap text-xs">{cmdOutput}</div>
            )}
          </div>

          {/* Command History */}
          <div className="card p-4">
            <h3 className="font-semibold mb-3">Command History</h3>
            {commands.map(c => (
              <div key={c.id} className="card p-3 mb-2">
                <div className="flex justify-between items-center mb-1">
                  <code className="text-sm font-mono" style={{ color: 'var(--accent)' }}>$ {c.command}</code>
                  <span className={`badge ${c.status === 'completed' ? 'badge-green' : c.status === 'pending' ? 'badge-yellow' : 'badge-red'}`}>{c.status}</span>
                </div>
                {c.output && <pre className="text-xs mt-1 max-h-24 overflow-auto font-mono" style={{ color: 'var(--text-secondary)' }}>{c.output}</pre>}
                <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>{new Date(c.requested_at).toLocaleString()}</p>
              </div>
            ))}
            {commands.length === 0 && <p className="text-center py-4" style={{ color: 'var(--text-secondary)' }}>No commands yet.</p>}
          </div>
        </div>
      )}

      {tab === 'services' && <ServicesTab agentId={agentId} />}
      {tab === 'xray' && <XrayTab agentId={agentId} />}
      {tab === 'firewall' && <FirewallTab agentId={agentId} />}
      {tab === 'install' && <InstallTab agentId={agentId} />}
    </div>
  );
}

function WatchedServices({ agentId, services_status }: { agentId: string; services_status: string | null }) {
  const [fullServices, setFullServices] = useState<any[] | null>(null);

  // Fetch full service list to get accurate status for any pinned service
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await API.fetch('/api/agents/' + agentId + '/services');
        if (res?.command_id) {
          let attempts = 0;
          const poll = setInterval(async () => {
            attempts++;
            try {
              const cmdRes = await API.fetch('/api/commands/bulk?ids=' + res.command_id);
              if (Array.isArray(cmdRes) && cmdRes.length > 0 && cmdRes[0].id === res.command_id && cmdRes[0].status === 'completed') {
                try {
                  const parsed = JSON.parse(cmdRes[0].output || '[]');
                  if (Array.isArray(parsed) && !cancelled) { setFullServices(parsed); setServiceCache(agentId, parsed); }
                } catch {}
                clearInterval(poll);
              }
            } catch {}
            if (attempts > 10) clearInterval(poll);
          }, 1500);
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [agentId]);

  const watchKey = 'vpsguard-watch-' + agentId;
  const defaultServices = ['sshd', 'x-ui', 'nginx', 'docker', 'ssh'];
  const [watched, setWatched] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(watchKey);
      if (stored) { const p = JSON.parse(stored); if (Array.isArray(p) && p.length > 0) return p; }
    } catch {}
    return defaultServices;
  });

  useEffect(() => {
    (async () => {
      try {
        const res = await API.fetch('/api/agents/' + agentId + '/watch');
        if (res?.services && Array.isArray(res.services) && res.services.length > 0) {
          setWatched(res.services);
          localStorage.setItem(watchKey, JSON.stringify(res.services));
        }
      } catch {}
    })();
  }, [agentId]);

  const allServices: any[] = (() => {
    try { const s = JSON.parse(services_status || '[]'); return Array.isArray(s) ? s : []; }
    catch { return []; }
  })();

  // Use full service list if available (more accurate), fall back to services_status
  const effectiveServices = fullServices || allServices;
  const findSvc = (name: string) => effectiveServices.find((s: any) => s.name === name);

  const addService = () => {
    const name = prompt('Service name to watch (ej: docker, cron, nginx):');
    if (name && name.trim()) {
      const next = watched.includes(name.trim()) ? watched : [...watched, name.trim()];
      setWatched(next);
      localStorage.setItem(watchKey, JSON.stringify(next));
      API.fetch('/api/agents/' + agentId + '/watch', { method: 'PUT', body: JSON.stringify({ services: next }) }).catch(() => {});
    }
  };

  const removeService = (name: string) => {
    const next = watched.filter(w => w !== name);
    setWatched(next);
      localStorage.setItem(watchKey, JSON.stringify(next.length > 0 ? next : defaultServices));
      API.fetch('/api/agents/' + agentId + '/watch', { method: 'PUT', body: JSON.stringify({ services: next.length > 0 ? next : defaultServices }) }).catch(() => {});
  };

  const resetWatched = () => {
    setWatched(defaultServices);
      localStorage.setItem(watchKey, JSON.stringify(defaultServices));
      API.fetch('/api/agents/' + agentId + '/watch', { method: 'PUT', body: JSON.stringify({ services: defaultServices }) }).catch(() => {});
  };

  return (
    <>
      <span className="text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>Watch:</span>
      {watched.map(name => {
        const svc = findSvc(name);
        const active = svc ? svc.active : null;
        return (
          <div key={name} className="relative group">
            <span className={'badge ' + (active === true ? 'badge-green' : active === false ? 'badge-red' : 'badge-yellow')}
              style={{ paddingRight: 18, cursor: 'pointer' }}
              title={active === null ? 'Status unknown' : active ? 'Running' : 'Stopped'}>
              {name}
              <span className={'ml-1 ' + (active === true ? '' : '')}>{active === true ? '✓' : active === false ? '✗' : '?'}</span>
              <button onClick={(e) => { e.stopPropagation(); removeService(name); }}
                className="absolute top-0.5 right-1 text-[10px] opacity-0 group-hover:opacity-100 transition-opacity"
                style={{ color: 'var(--text-tertiary)' }}
                title="Remove from watch list">&#x2715;</button>
            </span>
          </div>
        );
      })}
      <button onClick={addService}
        className="btn btn-sm text-[var(--accent)]" title="Add service to watch"
        style={{ padding: '2px 8px', fontSize: 11 }}>+ Add</button>
      {watched.length > 0 && watched.join(',') !== defaultServices.join(',') && (
        <button onClick={resetWatched} className="btn btn-sm"
          style={{ padding: '2px 8px', fontSize: 11 }}
          title="Reset to default services">Reset</button>
      )}
    </>
  );
}

function formatUptime(s: number): string {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m`;
}

/* ─── XRAY TAB ─────────────────────────────────────────────────────────── */
function ServicesTab({ agentId }: { agentId: string }) {
  const { toast } = useToast();
  const [services, setServices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive' | 'disabled'>('all');
  const [search, setSearch] = useState('');
  const [confirmModal, setConfirmModal] = useState<{ service: string; action: string } | null>(null);
  const [confirmPass, setConfirmPass] = useState('');
  const [confirmErr, setConfirmErr] = useState('');
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Favorites stored in localStorage
  const favKey = 'vpsguard-fav-services-' + agentId;
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(favKey) || '[]'); }
    catch { return []; }
  });

  const pinToWatch = (name: string) => {
    const watchKey = 'vpsguard-watch-' + agentId;
    try {
      const stored = JSON.parse(localStorage.getItem(watchKey) || 'null');
      const current = Array.isArray(stored) ? stored : ['sshd', 'x-ui', 'nginx', 'docker', 'ssh'];
      if (!current.includes(name)) {
        current.push(name);
        localStorage.setItem(watchKey, JSON.stringify(current));
        API.fetch('/api/agents/' + agentId + '/watch', { method: 'PUT', body: JSON.stringify({ services: current }) }).catch(() => {});
        toast('Pinned "' + name + '" to watch list');
      } else {
        toast('"' + name + '" already in watch list');
      }
    } catch {
      const current = ['sshd', 'x-ui', 'nginx', 'docker', 'ssh', name];
      localStorage.setItem(watchKey, JSON.stringify(current));
      API.fetch('/api/agents/' + agentId + '/watch', { method: 'PUT', body: JSON.stringify({ services: current }) }).catch(() => {});
      toast('Pinned "' + name + '" to watch list');
    }
  };

  const toggleFav = (name: string) => {
    const next = favorites.includes(name)
      ? favorites.filter(f => f !== name)
      : [...favorites, name];
    setFavorites(next);
    localStorage.setItem(favKey, JSON.stringify(next));
  };

  const fetchServices = async () => {
    setLoading(true);
    try {
      const res = await API.fetch(`/api/agents/${agentId}/services`);
      if (res?.command_id) {
        let attempts = 0;
        const poll = setInterval(async () => {
          attempts++;
          try {
            const cmdRes = await API.fetch(`/api/commands/bulk?ids=${res.command_id}`);
            if (Array.isArray(cmdRes) && cmdRes.length > 0 && cmdRes[0].id === res.command_id && cmdRes[0].status === 'completed') {
              try {
                const output = cmdRes[0].output || '[]';
                const parsed = JSON.parse(output);
                if (Array.isArray(parsed)) setServices(parsed);
              } catch (e) { console.error('Parse error:', e); }
              clearInterval(poll);
              setLoading(false);
            }
            if (attempts > 15) { clearInterval(poll); setLoading(false); }
          } catch { if (attempts > 15) { clearInterval(poll); setLoading(false); } }
        }, 1500);
      } else { setLoading(false); }
    } catch { setLoading(false); }
  };

  useEffect(() => { fetchServices(); }, [agentId]);

  const doAction = async (service: string, action: string, requirePass: boolean = false) => {
    if (requirePass && favorites.includes(service)) {
      setConfirmModal({ service, action });
      setConfirmPass('');
      setConfirmErr('');
      return;
    }
    executeAction(service, action);
  };

  const executeAction = async (service: string, action: string) => {
    setActionLoading(service + ':' + action);
    try {
      const res = await API.fetch(`/api/agents/${agentId}/services/${service}/${action}`, { method: 'POST' });
      if (res?.command_id) {} // service action sent
      setTimeout(() => { fetchServices(); setActionLoading(null); }, 2000);
    } catch { setActionLoading(null); }
    setConfirmModal(null);
  };

  const confirmWithPassword = async () => {
    if (!confirmPass) { setConfirmErr('Password required'); return; }
    setConfirmLoading(true);
    try {
      const res = await API.fetch('/api/auth/verify-password', {
        method: 'POST', body: JSON.stringify({ password: confirmPass })
      });
      if (res?.valid) {
        if (confirmModal) executeAction(confirmModal.service, confirmModal.action);
      } else {
        setConfirmErr('Invalid password');
      }
    } catch {
      setConfirmErr('Verification failed');
    }
    setConfirmLoading(false);
  };

  const sfilter = (list: any[]) => {
    if (!search) return list.sort((a, b) => a.name.localeCompare(b.name));
    const q = search.toLowerCase();
    return list.filter(s => s.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  };

  const activeSvcs = sfilter(services.filter(s => s.active && s.loaded));
  const inactiveSvcs = sfilter(services.filter(s => !s.active && s.loaded));
  const disabledSvcs = sfilter(services.filter(s => !s.enable));
  const favSvcs = sfilter(services.filter(s => favorites.includes(s.name)));

  if (loading) return <div className="card p-5 mt-4"><div className="skeleton h-48 w-full" /></div>;

  return (
    <div className="mt-4 space-y-4">
      {/* Confirm password modal */}
      {confirmModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmModal(null)}>
          <div className="card p-6 w-96" onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)' }}>
            <h3 className="font-semibold mb-2">Confirm Action</h3>
            <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
              Enter panel password to <strong>{confirmModal.action}</strong> service <code className="badge">{confirmModal.service}</code>
            </p>
            <input type="password" placeholder="Panel password" value={confirmPass}
              onChange={e => setConfirmPass(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && confirmWithPassword()}
              className="w-full mb-3 text-sm" autoFocus />
            {confirmErr && <p className="text-sm mb-2" style={{ color: 'var(--red)' }}>{confirmErr}</p>}
            <div className="flex gap-2">
              <button onClick={confirmWithPassword} disabled={confirmLoading}
                className="btn btn-primary">{confirmLoading ? 'Verifying...' : 'Confirm'}</button>
              <button onClick={() => setConfirmModal(null)} className="btn">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Services</h3>
          <div className="flex items-center gap-2">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{services.length} total</span>
            <button onClick={fetchServices} disabled={loading} className="btn btn-sm">
              {loading ? '...' : 'Refresh'}
            </button>
          </div>
        </div>
        {/* Search */}
        <input placeholder="Search services by name..." value={search} onChange={e => setSearch(e.target.value)}
          className="w-full text-sm" />
        {/* Filters */}
        <div className="flex gap-1">
          {[
            { key: 'all', label: 'All' },
            { key: 'active', label: 'Active', cls: 'badge-green' },
            { key: 'inactive', label: 'Inactive', cls: 'badge-red' },
            { key: 'disabled', label: 'Disabled', cls: 'badge-yellow' },
          ].map(f => (
            <button key={f.key} onClick={() => setFilter(f.key as any)}
              className={'btn btn-sm ' + (filter === f.key ? (f.cls || '') : '')}
              style={filter === f.key && !f.cls ? { background: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'var(--accent)' } : {}}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Favorite services - always shown first */}
      {(filter === 'all' || filter === 'active') && favSvcs.length > 0 && (
        <div>
          <h4 className="text-sm font-medium mb-2 flex items-center gap-2" style={{ color: 'var(--accent)' }}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z"/></svg>
            Favorites ({favSvcs.length})
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {favSvcs.map(s => (
              <div key={s.name} className="card p-3 flex items-center justify-between"
                style={{ borderLeft: '3px solid ' + (s.active ? 'var(--green)' : 'var(--red)') }}>
                <div className="min-w-0">
                  <div className="font-mono text-sm font-medium truncate">{s.name}</div>
                  <div className="flex gap-1 mt-1 flex-wrap">
                    <span className={'badge ' + (s.active ? 'badge-green' : 'badge-red')}>{s.active ? 'Active' : 'Inactive'}</span>
                    {s.enable && <span className="badge badge-blue">Enabled</span>}
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => toggleFav(s.name)} className="btn btn-sm"
                    title="Remove from favorites" style={{ color: 'var(--accent)' }}>Unstar</button>
                  <button onClick={() => pinToWatch(s.name)} className="btn btn-sm" title="Pin to header watch list"
                    style={{ color: 'var(--text-tertiary)', fontSize: 11 }}>Pin</button>
                  {s.active ? (
                    <>
                      <button onClick={() => doAction(s.name, 'stop', true)}
                        disabled={actionLoading === s.name + ':stop'}
                        className="btn btn-sm btn-danger">Stop</button>
                      <button onClick={() => doAction(s.name, 'restart', true)}
                        disabled={actionLoading === s.name + ':restart'}
                        className="btn btn-sm" style={{ color: 'var(--yellow)', borderColor: 'var(--yellow)' }}>Restart</button>
                    </>
                  ) : (
                    <button onClick={() => doAction(s.name, 'start', true)}
                      disabled={actionLoading === s.name + ':start'}
                      className="btn btn-sm" style={{ color: 'var(--green)', borderColor: 'var(--green)' }}>Start</button>
                  )}
                  <button onClick={() => doAction(s.name, s.enable ? 'disable' : 'enable', true)}
                    disabled={actionLoading === s.name + ':' + (s.enable ? 'disable' : 'enable')}
                    className="btn btn-sm" style={s.enable ? { color: 'var(--yellow)' } : { color: 'var(--green)' }}>{s.enable ? 'Disable' : 'Enable'}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active services */}
      {(filter === 'all' || filter === 'active') && activeSvcs.length > 0 && (
        <div>
          <h4 className="text-sm font-medium mb-2 flex items-center gap-2" style={{ color: 'var(--green)' }}>
            <span className="w-2 h-2 rounded-full" style={{ background: 'var(--green)' }} />
            Active ({activeSvcs.length})
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {activeSvcs.map(s => (
              <div key={s.name} className="card p-3 flex items-center justify-between">
                <div className="min-w-0">
                  <div className="font-mono text-sm font-medium truncate">{s.name}</div>
                  <div className="flex gap-1 mt-1 flex-wrap">
                    <span className="badge badge-green">Active</span>
                    {s.enable && <span className="badge badge-blue">Enabled</span>}
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  {!favorites.includes(s.name) && (
                    <button onClick={() => toggleFav(s.name)} className="btn btn-sm" title="Add to favorites"
                      style={{ color: 'var(--yellow)' }}>Star</button>
                  )}
                  <button onClick={() => pinToWatch(s.name)} className="btn btn-sm" title="Pin to header watch list"
                    style={{ color: 'var(--text-tertiary)', fontSize: 11 }}>Pin</button>
                  <button onClick={() => doAction(s.name, 'stop', true)}
                    disabled={actionLoading === s.name + ':stop'}
                    className="btn btn-sm btn-danger">Stop</button>
                  <button onClick={() => doAction(s.name, 'restart', true)}
                    disabled={actionLoading === s.name + ':restart'}
                    className="btn btn-sm" style={{ color: 'var(--yellow)', borderColor: 'var(--yellow)' }}>Restart</button>
                  <button onClick={() => doAction(s.name, s.enable ? 'disable' : 'enable', true)}
                    disabled={actionLoading === s.name + ':' + (s.enable ? 'disable' : 'enable')}
                    className="btn btn-sm" style={s.enable ? { color: 'var(--yellow)' } : { color: 'var(--green)' }}>{s.enable ? 'Disable' : 'Enable'}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Inactive services */}
      {(filter === 'all' || filter === 'inactive') && inactiveSvcs.length > 0 && (
        <div>
          <h4 className="text-sm font-medium mb-2 flex items-center gap-2" style={{ color: 'var(--red)' }}>
            <span className="w-2 h-2 rounded-full" style={{ background: 'var(--red)' }} />
            Inactive ({inactiveSvcs.length})
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {inactiveSvcs.map(s => (
              <div key={s.name} className="card p-3 flex items-center justify-between opacity-75 hover:opacity-100 transition-opacity">
                <div className="min-w-0">
                  <div className="font-mono text-sm font-medium truncate">{s.name}</div>
                  <div className="flex gap-1 mt-1 flex-wrap">
                    <span className="badge badge-red">Inactive</span>
                    {s.enable && <span className="badge badge-blue">Enabled</span>}
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  {!favorites.includes(s.name) && (
                    <button onClick={() => toggleFav(s.name)} className="btn btn-sm" title="Add to favorites"
                      style={{ color: 'var(--yellow)' }}>Star</button>
                  )}
                  <button onClick={() => pinToWatch(s.name)} className="btn btn-sm" title="Pin to header watch list"
                    style={{ color: 'var(--text-tertiary)', fontSize: 11 }}>Pin</button>
                  <button onClick={() => doAction(s.name, 'start', true)}
                    disabled={actionLoading === s.name + ':start'}
                    className="btn btn-sm" style={{ color: 'var(--green)', borderColor: 'var(--green)' }}>Start</button>
                  <button onClick={() => doAction(s.name, s.enable ? 'disable' : 'enable', true)}
                    disabled={actionLoading === s.name + ':' + (s.enable ? 'disable' : 'enable')}
                    className="btn btn-sm" style={s.enable ? { color: 'var(--yellow)' } : { color: 'var(--green)' }}>{s.enable ? 'Disable' : 'Enable'}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Disabled services */}
      {(filter === 'all' || filter === 'disabled') && disabledSvcs.length > 0 && (
        <div>
          <h4 className="text-sm font-medium mb-2 flex items-center gap-2" style={{ color: 'var(--yellow)' }}>
            <span className="w-2 h-2 rounded-full" style={{ background: 'var(--yellow)' }} />
            Disabled at boot ({disabledSvcs.length})
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {disabledSvcs.map(s => (
              <div key={s.name} className="card p-3 flex items-center justify-between">
                <div className="min-w-0">
                  <div className="font-mono text-sm font-medium truncate">{s.name}</div>
                  <div className="flex gap-1 mt-1 flex-wrap">
                    <span className={'badge ' + (s.active ? 'badge-green' : 'badge-red')}>{s.active ? 'Active' : 'Inactive'}</span>
                    <span className="badge badge-yellow">Disabled</span>
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  {!favorites.includes(s.name) && (
                    <button onClick={() => toggleFav(s.name)} className="btn btn-sm" title="Add to favorites"
                      style={{ color: 'var(--yellow)' }}>Star</button>
                  )}
                  <button onClick={() => pinToWatch(s.name)} className="btn btn-sm" title="Pin to header watch list"
                    style={{ color: 'var(--text-tertiary)', fontSize: 11 }}>Pin</button>
                  <button onClick={() => doAction(s.name, 'enable', true)}
                    disabled={actionLoading === s.name + ':enable'}
                    className="btn btn-sm" style={{ color: 'var(--green)' }}>Enable</button>
                  {s.active ? (
                    <button onClick={() => doAction(s.name, 'stop', true)}
                      disabled={actionLoading === s.name + ':stop'}
                      className="btn btn-sm btn-danger">Stop</button>
                  ) : (
                    <button onClick={() => doAction(s.name, 'start', true)}
                      disabled={actionLoading === s.name + ':start'}
                      className="btn btn-sm" style={{ color: 'var(--green)', borderColor: 'var(--green)' }}>Start</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {services.length === 0 && (
        <div className="card p-8 text-center" style={{ color: 'var(--text-secondary)' }}>
          <p>No services data available.</p>
          <p className="text-xs mt-1">Click Refresh to fetch service list.</p>
        </div>
      )}
    </div>
  );
}

function XrayTab({ agentId }: { agentId: string }) {
  const [data, setData] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [logType, setLogType] = useState<'access' | 'error' | null>(null);
  const [logOutput, setLogOutput] = useState('');
  const [logLoading, setLogLoading] = useState(false);
  const [msg, setMsg] = useState('');

  // Poll a command until completed, return its output
  const pollCommand = (commandId: string, onDone: (output: string) => void, maxAttempts = 20) => {
    let attempts = 0;
    const poll = setInterval(async () => {
      attempts++;
      try {
        const r = await API.fetch(`/api/commands/bulk?ids=${commandId}`);
        if (Array.isArray(r) && r.length > 0 && r[0].status === 'completed') {
          clearInterval(poll);
          onDone(r[0].output || '');
        } else if (attempts >= maxAttempts) {
          clearInterval(poll);
          onDone('');
        }
      } catch { if (attempts >= maxAttempts) { clearInterval(poll); onDone(''); } }
    }, 1500);
  };

  const fetchCached = async () => {
    try { const r = await API.fetch(`/api/agents/${agentId}/xray`); if (r?.xray) setData(r.xray); } catch {}
  };

  const refreshNow = async () => {
    setRefreshing(true); setMsg('');
    try {
      const r = await API.fetch(`/api/agents/${agentId}/xray/refresh`, { method: 'POST' });
      if (r?.command_id) {
        pollCommand(r.command_id, (output) => {
          try { const parsed = JSON.parse(output); if (parsed?.panel) setData(parsed); } catch {}
          setRefreshing(false);
        });
      } else { setMsg(r?.error || 'Agent offline'); setRefreshing(false); }
    } catch { setRefreshing(false); }
  };

  const fetchLogs = async (type: 'access' | 'error') => {
    setLogType(type); setLogLoading(true); setLogOutput('');
    try {
      const r = await API.fetch(`/api/agents/${agentId}/xray/logs?type=${type}`);
      if (r?.command_id) {
        pollCommand(r.command_id, (output) => { setLogOutput(output || '(sin salida)'); setLogLoading(false); });
      } else { setLogOutput(r?.error || 'Agent offline'); setLogLoading(false); }
    } catch { setLogOutput('(error solicitando logs)'); setLogLoading(false); }
  };

  const restartXui = async () => {
    if (!confirm('¿Reiniciar el servicio x-ui? Las conexiones activas se cortarán unos segundos.')) return;
    setMsg('Reiniciando x-ui...');
    await API.fetch(`/api/agents/${agentId}/services/x-ui/restart`, { method: 'POST' });
    setTimeout(() => { refreshNow(); setMsg(''); }, 4000);
  };

  const doUpdate = async () => {
    if (!confirm('¿Actualizar xray-core a la última versión?')) return;
    setUpdating(true);
    try { const r = await API.fetch(`/api/agents/${agentId}/xray/update`, { method: 'POST' }); setMsg(r?.message || r?.error || ''); } catch {}
    setUpdating(false);
  };

  useEffect(() => { fetchCached(); refreshNow(); }, [agentId]);

  const St = ({ ok, labelOk, labelBad }: { ok: boolean; labelOk: string; labelBad: string }) => (
    <span className={`badge ${ok ? 'badge-green' : 'badge-red'}`}>{ok ? labelOk : labelBad}</span>
  );

  return (
    <div className="mt-4 space-y-4">
      {/* Estado */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold">📡 Xray — Diagnóstico</h3>
          <div className="flex gap-2">
            <button onClick={refreshNow} disabled={refreshing} className="btn btn-sm">{refreshing ? 'Consultando...' : '🔄 Refresh'}</button>
            <button onClick={restartXui} className="btn btn-sm">↻ Restart x-ui</button>
            <button onClick={doUpdate} disabled={updating} className="btn btn-sm">{updating ? '...' : '⬆ Update Core'}</button>
          </div>
        </div>

        {data ? (
          <>
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              <span className="badge badge-blue">{data.panel || 'unknown'}{data.version ? ` ${data.version}` : ''}</span>
              <St ok={!!data.running} labelOk="x-ui: activo" labelBad="x-ui: caído" />
              <St ok={!!data.xray_running} labelOk="proceso xray: activo" labelBad="proceso xray: caído" />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div><span style={{ color: 'var(--text-secondary)' }}>Xray Core</span><br/><span className="font-mono">{data.xray_version || '—'}</span></div>
              <div><span style={{ color: 'var(--text-secondary)' }}>Puerto panel 3x-ui</span><br/><span className="font-mono" style={{ color: 'var(--accent)' }}>{data.panel_port || '—'}</span></div>
              <div><span style={{ color: 'var(--text-secondary)' }}>Conexiones totales</span><br/><span className="font-mono" style={{ color: 'var(--accent)' }}>{data.total_connections ?? '—'}</span></div>
              <div><span style={{ color: 'var(--text-secondary)' }}>Xray uptime / RAM</span><br/><span className="font-mono">{data.xray_uptime || '—'}{data.xray_memory_mb ? ` · ${data.xray_memory_mb.toFixed(0)} MB` : ''}</span></div>
            </div>
          </>
        ) : (
          <p className="text-sm py-4 text-center" style={{ color: 'var(--text-secondary)' }}>
            {refreshing ? 'Consultando al agente...' : 'Sin datos aún — pulsa Refresh'}
          </p>
        )}
        {msg && <p className="text-sm mt-3" style={{ color: 'var(--text-secondary)' }}>{msg}</p>}
      </div>

      {/* Puertos xray (inbounds) */}
      {data?.ports && data.ports.length > 0 && (
        <div className="card p-5">
          <h4 className="font-semibold mb-3 text-sm">Puertos escuchando (inbounds xray)</h4>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs" style={{ color: 'var(--text-secondary)' }}>
                <th className="pb-2">Puerto</th><th className="pb-2">Protocolo</th><th className="pb-2">Conexiones activas</th>
              </tr>
            </thead>
            <tbody>
              {data.ports.map((p: any, i: number) => (
                <tr key={i} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                  <td className="py-1.5 font-mono" style={{ color: 'var(--accent)' }}>{p.port}</td>
                  <td className="py-1.5 font-mono">{p.protocol}</td>
                  <td className="py-1.5 font-mono">{p.connections > 0
                    ? <span style={{ color: 'var(--green)' }}>{p.connections}</span>
                    : <span style={{ color: 'var(--text-tertiary)' }}>0</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (!data.ports || data.ports.length === 0) && data.xray_running && (
        <div className="card p-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Proceso xray activo pero no se detectaron puertos (puede requerir permisos root en el agente).
        </div>
      )}

      {/* Logs */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-3">
          <h4 className="font-semibold text-sm">Logs</h4>
          <div className="flex gap-2">
            <button onClick={() => fetchLogs('access')} disabled={logLoading}
              className={`btn btn-sm ${logType === 'access' ? 'btn-primary' : ''}`}>Access log</button>
            <button onClick={() => fetchLogs('error')} disabled={logLoading}
              className={`btn btn-sm ${logType === 'error' ? 'btn-primary' : ''}`}>Error log</button>
          </div>
        </div>
        {logLoading ? (
          <div className="skeleton h-32 w-full" />
        ) : logOutput ? (
          <pre className="terminal p-3 max-h-80 overflow-auto whitespace-pre-wrap text-xs">{logOutput}</pre>
        ) : (
          <p className="text-sm text-center py-4" style={{ color: 'var(--text-tertiary)' }}>
            Pulsa "Access log" o "Error log" para traer los últimos 100 registros del VPS.
          </p>
        )}
      </div>
    </div>
  );
}

/* ─── FIREWALL TAB ─────────────────────────────────────────────────────── */
const FW_TEMPLATES = [
  { label: 'SSH', port: '22', protocol: 'tcp' },
  { label: 'HTTP', port: '80', protocol: 'tcp' },
  { label: 'HTTPS', port: '443', protocol: 'tcp' },
  { label: 'MySQL', port: '3306', protocol: 'tcp' },
  { label: 'PostgreSQL', port: '5432', protocol: 'tcp' },
  { label: 'DNS', port: '53', protocol: 'udp' },
];

const FW_TABLES = [
  { key: 'filter', label: 'Filter', chains: ['INPUT', 'FORWARD', 'OUTPUT'], defaultChain: 'INPUT' },
  { key: 'nat', label: 'NAT', chains: ['PREROUTING', 'INPUT', 'OUTPUT', 'POSTROUTING'], defaultChain: 'PREROUTING' },
  { key: 'mangle', label: 'Mangle', chains: ['PREROUTING', 'INPUT', 'FORWARD', 'OUTPUT', 'POSTROUTING'], defaultChain: 'PREROUTING' },
  { key: 'raw', label: 'Raw', chains: ['PREROUTING', 'OUTPUT'], defaultChain: 'PREROUTING' },
];

function FirewallTab({ agentId }: { agentId: string }) {
  const { toast } = useToast();
  const [fw, setFw] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [search, setSearch] = useState('');
  const [port, setPort] = useState('');
  const [protocol, setProtocol] = useState<string>('tcp');
  const [action, setAction] = useState<string>('ALLOW');
  const [from, setFrom] = useState('');
  const [editModal, setEditModal] = useState<any>(null);
  const [confirmDelete, setConfirmDelete] = useState<any>(null);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [activeTable, setActiveTable] = useState('filter');
  const [chain, setChain] = useState('');
  const [natTarget, setNatTarget] = useState('DNAT');
  const [toDest, setToDest] = useState('');
  const [toSource, setToSource] = useState('');
  const [mangleTarget, setMangleTarget] = useState('MARK');
  const [setMark, setSetMark] = useState('');
  const [rawTarget, setRawTarget] = useState('NOTRACK');

  const fetchFw = async (table?: string) => {
    setLoading(true);
    try {
      const t = table || (advancedMode ? activeTable : undefined);
      const url = t ? `/api/agents/${agentId}/firewall?table=${t}` : `/api/agents/${agentId}/firewall`;
      const r = await API.fetch(url);
      if (r?.firewall) {
        setFw({ ...r.firewall, updated_at: r.updated_at });
      }
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    if (!advancedMode) fetchFw();
  }, [agentId, advancedMode]);

  useEffect(() => {
    if (advancedMode) fetchFw(activeTable);
  }, [agentId, advancedMode, activeTable]);

  useEffect(() => {
    const i = setInterval(() => { if (loading) return; fetchFw(); }, 15000);
    return () => clearInterval(i);
  }, [agentId, advancedMode, activeTable, loading]);

  const refreshFw = async () => {
    setActionLoading('refresh');
    try {
      const t = advancedMode ? activeTable : undefined;
      const url = t ? `/api/agents/${agentId}/firewall/refresh?table=${t}` : `/api/agents/${agentId}/firewall/refresh`;
      const res = await API.fetch(url, { method: 'POST' });
      if (res?.command_id) {
        let attempts = 0;
        const poll = setInterval(async () => {
          attempts++;
          try {
            const cmdRes = await API.fetch(`/api/commands/bulk?ids=${res.command_id}`);
            if (Array.isArray(cmdRes) && cmdRes.length > 0 && cmdRes[0].id === res.command_id && cmdRes[0].status === 'completed') {
              clearInterval(poll);
              try {
                const output = cmdRes[0].output || '{}';
                const parsed = JSON.parse(output);
                setFw({ ...parsed, updated_at: new Date().toISOString() });
              } catch { fetchFw(); }
              setActionLoading(null);
            }
            if (attempts > 15) { clearInterval(poll); setActionLoading(null); fetchFw(); }
          } catch { if (attempts > 15) { clearInterval(poll); setActionLoading(null); fetchFw(); } }
        }, 1500);
      } else { setActionLoading(null); }
    } catch { setActionLoading(null); }
  };

  const pollCommand = (commandId: string, onDone: (status: string, output: string) => void) => {
    let attempts = 0;
    const poll = setInterval(async () => {
      attempts++;
      try {
        const cmdRes = await API.fetch(`/api/commands/bulk?ids=${commandId}`);
        if (Array.isArray(cmdRes) && cmdRes.length > 0 && cmdRes[0].id === commandId) {
          if (cmdRes[0].status === 'completed' || cmdRes[0].status === 'failed') {
            clearInterval(poll);
            onDone(cmdRes[0].status, cmdRes[0].output || '');
            return;
          }
        }
        if (attempts > 15) { clearInterval(poll); onDone('timeout', ''); }
      } catch { if (attempts > 15) { clearInterval(poll); onDone('timeout', ''); } }
    }, 1500);
  };

  const getActiveTableInfo = () => FW_TABLES.find(t => t.key === activeTable) || FW_TABLES[0];

  const addRule = async () => {
    if (!advancedMode || activeTable === 'filter') {
      if (!port) { setMsg('Port is required'); return; }
    }
    if (advancedMode && activeTable === 'nat' && natTarget === 'DNAT' && !toDest) {
      setMsg('To-Destination is required for DNAT'); return;
    }
    if (advancedMode && activeTable === 'mangle' && !setMark) {
      setMsg('Mark/TOS/TTL value is required'); return;
    }
    setActionLoading('add');
    setMsg('');
    try {
      const body: any = { table: advancedMode ? activeTable : 'filter' };
      body.chain = chain || getActiveTableInfo().defaultChain;

      if (!advancedMode || activeTable === 'filter') {
        body.port = port;
        body.protocol = protocol;
        body.action = action;
        body.from = from || undefined;
      } else if (activeTable === 'nat') {
        body.port = port || undefined;
        body.protocol = protocol;
        body.action = natTarget;
        if (natTarget === 'DNAT') body.to_destination = toDest;
        if (natTarget === 'SNAT') body.to_source = toSource;
      } else if (activeTable === 'mangle') {
        body.port = port || undefined;
        body.protocol = protocol || undefined;
        body.action = mangleTarget;
        if (mangleTarget === 'MARK') body.set_mark = setMark;
        if (mangleTarget === 'TOS') body.set_tos = setMark;
        if (mangleTarget === 'TTL') body.ttl = setMark;
      } else if (activeTable === 'raw') {
        body.port = port || undefined;
        body.protocol = protocol || undefined;
        body.action = 'NOTRACK';
      }

      const res = await API.fetch(`/api/agents/${agentId}/firewall/rule`, {
        method: 'POST',
        body: JSON.stringify(body)
      });
      if (res?.command_id) {
        setMsg('Adding rule...');
        pollCommand(res.command_id, (status) => {
          setActionLoading(null);
          if (status === 'completed') {
            setMsg(res.message || 'Rule added');
            setPort(''); setFrom(''); setAction('ALLOW'); setToDest(''); setToSource(''); setSetMark(''); setProtocol('tcp');
            toast('Rule added' + (port ? ': ' + port + '/' + protocol.toUpperCase() : ''));
          } else {
            setMsg('Failed to add rule');
            toast('Failed to add rule', 'error');
          }
          refreshFw();
        });
      } else {
        setActionLoading(null);
        setMsg(res?.message || 'Rule added');
        setPort(''); setFrom(''); setAction('ALLOW'); setToDest(''); setToSource(''); setSetMark(''); setProtocol('tcp');
        toast('Rule added');
        refreshFw();
      }
    } catch { setActionLoading(null); setMsg('Failed to add rule'); }
  };

  const deleteRule = async (rulePort: string, ruleProtocol: string, ruleTable?: string, ruleChain?: string) => {
    setConfirmDelete(null);
    setActionLoading('del:' + rulePort + '/' + ruleProtocol);
    setMsg('');
    try {
      const body: any = { port: rulePort, protocol: ruleProtocol };
      if (advancedMode) {
        body.table = ruleTable || activeTable;
        body.chain = ruleChain || chain || getActiveTableInfo().defaultChain;
      }
      const res = await API.fetch(`/api/agents/${agentId}/firewall/rule`, {
        method: 'DELETE',
        body: JSON.stringify(body)
      });
      if (res?.command_id) {
        setMsg('Deleting rule...');
        pollCommand(res.command_id, (status) => {
          setActionLoading(null);
          if (status === 'completed') {
            toast('Rule deleted: ' + rulePort + '/' + ruleProtocol.toUpperCase());
          } else {
            toast('Failed to delete rule', 'error');
            setMsg('Failed to delete rule');
          }
          refreshFw();
        });
      } else {
        setActionLoading(null);
        toast('Rule deleted');
        refreshFw();
      }
    } catch { setActionLoading(null); setMsg('Failed to delete rule'); }
  };

  const editRule = async (oldPort: string, oldProtocol: string, oldTable?: string, oldChain?: string) => {
    if (!editModal) return;
    const { port: newPort, protocol: newProtocol, action: newAction, table: newTable, chain: newChain } = editModal;
    if (!newPort) { setMsg('Port is required'); return; }
    setEditModal(null);
    const loadingKey = 'edit:' + oldPort + '/' + oldProtocol;
    setActionLoading(loadingKey);
    setMsg('');
    const mkBody = (port: string, protocol: string, action?: string, tbl?: string, chn?: string) => {
      const b: any = { port, protocol };
      if (action) b.action = action;
      if (advancedMode) {
        b.table = tbl || 'filter';
        b.chain = chn || getActiveTableInfo().defaultChain;
      }
      return b;
    };
    try {
      const delRes = await API.fetch(`/api/agents/${agentId}/firewall/rule`, {
        method: 'DELETE',
        body: JSON.stringify(mkBody(oldPort, oldProtocol, undefined, oldTable, oldChain))
      });
      if (delRes?.command_id) {
        let a = 0;
        await new Promise<void>((resolve) => {
          const poll = setInterval(async () => {
            a++;
            try {
              const cmdRes = await API.fetch(`/api/commands/bulk?ids=${delRes.command_id}`);
              if (Array.isArray(cmdRes) && cmdRes.length > 0 && cmdRes[0].status === 'completed') {
                clearInterval(poll); resolve();
              }
              if (a > 15) { clearInterval(poll); resolve(); }
            } catch { if (a > 15) { clearInterval(poll); resolve(); } }
          }, 1500);
        });
      }
      const addRes = await API.fetch(`/api/agents/${agentId}/firewall/rule`, {
        method: 'POST',
        body: JSON.stringify(mkBody(newPort, newProtocol, newAction, newTable, newChain))
      });
      if (addRes?.command_id) {
        setMsg('Updating rule...');
        pollCommand(addRes.command_id, (status) => {
          setActionLoading(null);
          if (status === 'completed') {
            toast('Rule updated: ' + oldPort + '/' + oldProtocol.toUpperCase() + ' → ' + newPort + '/' + newProtocol.toUpperCase());
          } else {
            toast('Failed to update rule', 'error');
            setMsg('Failed to update rule');
          }
          refreshFw();
        });
      } else {
        setActionLoading(null);
        toast('Rule updated');
        refreshFw();
      }
    } catch { setActionLoading(null); refreshFw(); }
  };

  const sfilter = (rules: any[]) => {
    if (!search) return rules;
    const q = search.toLowerCase();
    return rules.filter(r =>
      (r.port || '').toLowerCase().includes(q) ||
      (r.protocol || '').toLowerCase().includes(q) ||
      (r.action || '').toLowerCase().includes(q) ||
      (r.from || '').toLowerCase().includes(q) ||
      (r.chain || '').toLowerCase().includes(q) ||
      (r.table || '').toLowerCase().includes(q)
    );
  };

  const filteredRules = sfilter(fw?.rules || []);

  if (loading && !fw) return <div className="card p-5 mt-4"><div className="skeleton h-48 w-full" /></div>;

  return (
    <div className="mt-4 space-y-4">
      {editModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setEditModal(null)}>
          <div className="card p-6 w-96" onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)' }}>
              <h3 className="font-semibold mb-2">Edit Rule</h3>
            <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
              Change port/protocol/action for <code className="badge">{editModal.oldPort}/{editModal.oldProtocol}</code>
              {advancedMode && <span> on <code className="badge">{editModal.oldTable}/{editModal.oldChain || 'default'}</code></span>}
            </p>
            <div className="space-y-3">
              <input type="text" placeholder="Port" value={editModal.port}
                onChange={e => setEditModal({ ...editModal, port: e.target.value })}
                className="w-full text-sm font-mono" />
              <select value={editModal.protocol}
                onChange={e => setEditModal({ ...editModal, protocol: e.target.value })}
                className="w-full text-sm">
                <option value="tcp">TCP</option>
                <option value="udp">UDP</option>
              </select>
              <select value={editModal.action}
                onChange={e => setEditModal({ ...editModal, action: e.target.value })}
                className="w-full text-sm">
                <option value="ALLOW">ALLOW</option>
                <option value="DENY">DENY</option>
              </select>
              {advancedMode && (
                <div className="flex gap-2">
                  <select value={editModal.table}
                    onChange={e => setEditModal({ ...editModal, table: e.target.value, chain: '' })}
                    className="w-full text-sm">
                    {FW_TABLES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>
                  <select value={editModal.chain}
                    onChange={e => setEditModal({ ...editModal, chain: e.target.value })}
                    className="w-full text-sm">
                    <option value="">Default</option>
                    {(FW_TABLES.find(t => t.key === editModal.table) || FW_TABLES[0]).chains.map(ch => (
                      <option key={ch} value={ch}>{ch}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            {msg && <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>{msg}</p>}
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => editRule(editModal.oldPort, editModal.oldProtocol, editModal.oldTable, editModal.oldChain)}
                disabled={actionLoading === 'edit:' + editModal.oldPort + '/' + editModal.oldProtocol}
                className="btn btn-primary">
                {actionLoading === 'edit:' + editModal.oldPort + '/' + editModal.oldProtocol ? 'Saving...' : 'Save'}
              </button>
              <button type="button" onClick={() => setEditModal(null)} className="btn">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDelete(null)}>
          <div className="card p-6 w-96" onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)' }}>
            <h3 className="font-semibold mb-2">Delete Rule</h3>
            <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
              Are you sure you want to delete rule <code className="badge">{confirmDelete.port}/{confirmDelete.protocol}</code>
              {advancedMode && <span> on <code className="badge">{confirmDelete.table || 'filter'}/{confirmDelete.chain || 'auto'}</code></span>}?
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => deleteRule(confirmDelete.port, confirmDelete.protocol, confirmDelete.table, confirmDelete.chain)}
                disabled={actionLoading === 'del:' + confirmDelete.port + '/' + confirmDelete.protocol}
                className="btn btn-danger">
                {actionLoading === 'del:' + confirmDelete.port + '/' + confirmDelete.protocol ? 'Deleting...' : 'Delete'}
              </button>
              <button type="button" onClick={() => setConfirmDelete(null)} className="btn">Cancel</button>
            </div>
          </div>
        </div>
      )}

      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h3 className="font-semibold">Firewall Manager</h3>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none" style={{ color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={advancedMode} onChange={e => { setAdvancedMode(e.target.checked); if (!e.target.checked) setChain(''); }}
                className="cursor-pointer" />
              Advanced
            </label>
          </div>
          <div className="flex items-center gap-2">
            {fw && (
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {(fw.rules || []).length} rules
              </span>
            )}
            <button type="button" onClick={refreshFw} disabled={actionLoading === 'refresh'} className="btn btn-sm">
              {actionLoading === 'refresh' ? '...' : 'Refresh'}
            </button>
          </div>
        </div>
        {fw && (
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Backend:</span>
            <span className="badge badge-blue">{fw.uses || 'ufw'}</span>
            <span className={'badge ' + (fw.active ? 'badge-green' : 'badge-red')}>
              {fw.active ? 'Active' : 'Inactive'}
            </span>
            {fw.updated_at && (
              <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                Updated: {new Date(fw.updated_at).toLocaleString()}
              </span>
            )}
          </div>
        )}
        {advancedMode && (
          <div className="flex items-center gap-1">
            {FW_TABLES.map(t => (
              <button key={t.key} type="button"
                onClick={() => { setActiveTable(t.key); setChain(''); }}
                className={'btn btn-sm ' + (activeTable === t.key ? 'btn-primary' : '')}
                style={activeTable !== t.key ? { background: 'var(--bg)' } : {}}>
                {t.label}
              </button>
            ))}
            <span className="text-xs ml-2" style={{ color: 'var(--text-secondary)' }}>Chain:</span>
            <select value={chain} onChange={e => setChain(e.target.value)} className="text-xs" style={{ maxWidth: 130 }}>
              <option value="">Default</option>
              {getActiveTableInfo().chains.map(ch => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
            <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
              {getActiveTableInfo().label}
            </span>
          </div>
        )}
        <input placeholder={advancedMode ? "Search rules by port, protocol, chain, table, action..." : "Search rules by port, protocol, action, or source..."} value={search}
          onChange={e => setSearch(e.target.value)} className="w-full text-sm" />
      </div>

      {(!advancedMode || activeTable === 'filter') && (
        <div className="card p-3">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Quick templates:</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {FW_TEMPLATES.map(t => (
              <button key={t.label} type="button" onClick={() => { setPort(t.port); setProtocol(t.protocol); }}
                className={'btn btn-sm ' + (port === t.port && protocol === t.protocol ? 'btn-primary' : '')}
                style={port === t.port && protocol === t.protocol ? {} : { background: 'var(--bg)' }}>
                {t.label}:{t.port}/{t.protocol.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}

      {(!advancedMode || activeTable === 'filter') ? (
        <div className="card p-3">
          <div className="flex items-center gap-2 flex-wrap">
            <input placeholder="Port (e.g. 8080)" value={port} onChange={e => setPort(e.target.value)}
              className="w-24 text-sm font-mono" disabled={actionLoading === 'add'} />
            <select value={protocol} onChange={e => setProtocol(e.target.value)}
              className="text-sm" disabled={actionLoading === 'add'}>
              <option value="tcp">TCP</option>
              <option value="udp">UDP</option>
            </select>
            <select value={action} onChange={e => setAction(e.target.value)}
              className="text-sm" disabled={actionLoading === 'add'}>
              <option value="ALLOW">ALLOW</option>
              <option value="DENY">DENY</option>
            </select>
            <input placeholder="From (optional IP)" value={from} onChange={e => setFrom(e.target.value)}
              className="w-36 text-sm font-mono" disabled={actionLoading === 'add'} />
            <button type="button" onClick={addRule} disabled={actionLoading === 'add'}
              className={'btn btn-sm ' + (action === 'ALLOW' ? 'btn-primary' : 'btn-danger')}>
              {actionLoading === 'add' ? 'Adding...' : (action === 'ALLOW' ? '+ Allow' : '+ Deny')}
            </button>
          </div>
          {msg && <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>{msg}</p>}
        </div>
      ) : activeTable === 'nat' ? (
        <div className="card p-3">
          <div className="flex items-center gap-2 flex-wrap">
            <select value={chain} onChange={e => setChain(e.target.value)} className="text-xs" style={{ maxWidth: 140 }}>
              <option value="">Chain</option>
              {getActiveTableInfo().chains.map(ch => <option key={ch} value={ch}>{ch}</option>)}
            </select>
            <select value={natTarget} onChange={e => setNatTarget(e.target.value)}
              className="text-sm" disabled={actionLoading === 'add'}>
              <option value="DNAT">DNAT</option>
              <option value="SNAT">SNAT</option>
              <option value="MASQUERADE">MASQUERADE</option>
              <option value="REDIRECT">REDIRECT</option>
            </select>
            <select value={protocol} onChange={e => setProtocol(e.target.value)}
              className="text-sm" disabled={actionLoading === 'add'}>
              <option value="tcp">TCP</option>
              <option value="udp">UDP</option>
            </select>
            <input placeholder="DPort" value={port} onChange={e => setPort(e.target.value)}
              className="w-20 text-sm font-mono" disabled={actionLoading === 'add'} />
            {natTarget === 'DNAT' && <input placeholder="To (e.g. 10.0.0.1:8080)" value={toDest} onChange={e => setToDest(e.target.value)}
              className="w-44 text-sm font-mono" disabled={actionLoading === 'add'} />}
            {natTarget === 'SNAT' && <input placeholder="To-Source (e.g. 10.0.0.1)" value={toSource} onChange={e => setToSource(e.target.value)}
              className="w-44 text-sm font-mono" disabled={actionLoading === 'add'} />}
            <button type="button" onClick={addRule} disabled={actionLoading === 'add'} className="btn btn-sm btn-primary">
              {actionLoading === 'add' ? 'Adding...' : '+ Add NAT Rule'}
            </button>
          </div>
          {msg && <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>{msg}</p>}
        </div>
      ) : activeTable === 'mangle' ? (
        <div className="card p-3">
          <div className="flex items-center gap-2 flex-wrap">
            <select value={chain} onChange={e => setChain(e.target.value)} className="text-xs" style={{ maxWidth: 140 }}>
              <option value="">Chain</option>
              {getActiveTableInfo().chains.map(ch => <option key={ch} value={ch}>{ch}</option>)}
            </select>
            <select value={mangleTarget} onChange={e => setMangleTarget(e.target.value)}
              className="text-sm" disabled={actionLoading === 'add'}>
              <option value="MARK">MARK</option>
              <option value="TOS">TOS</option>
              <option value="TTL">TTL</option>
            </select>
            <select value={protocol} onChange={e => setProtocol(e.target.value)}
              className="text-sm" disabled={actionLoading === 'add'}>
              <option value="tcp">TCP</option>
              <option value="udp">UDP</option>
              <option value="">Any</option>
            </select>
            <input placeholder="DPort" value={port} onChange={e => setPort(e.target.value)}
              className="w-20 text-sm font-mono" disabled={actionLoading === 'add'} />
            <input placeholder={mangleTarget === 'MARK' ? 'Set-Mark (e.g. 1)' : mangleTarget === 'TOS' ? 'Set-TOS (e.g. 0x10)' : 'TTL (e.g. 64)'}
              value={setMark} onChange={e => setSetMark(e.target.value)}
              className="w-36 text-sm font-mono" disabled={actionLoading === 'add'} />
            <button type="button" onClick={addRule} disabled={actionLoading === 'add'} className="btn btn-sm btn-primary">
              {actionLoading === 'add' ? 'Adding...' : '+ Add Mangle Rule'}
            </button>
          </div>
          {msg && <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>{msg}</p>}
        </div>
      ) : activeTable === 'raw' ? (
        <div className="card p-3">
          <div className="flex items-center gap-2 flex-wrap">
            <select value={chain} onChange={e => setChain(e.target.value)} className="text-xs" style={{ maxWidth: 140 }}>
              <option value="">Chain</option>
              {getActiveTableInfo().chains.map(ch => <option key={ch} value={ch}>{ch}</option>)}
            </select>
            <select value={rawTarget} onChange={e => setRawTarget(e.target.value)}
              className="text-sm" disabled={actionLoading === 'add'}>
              <option value="NOTRACK">NOTRACK</option>
            </select>
            <select value={protocol} onChange={e => setProtocol(e.target.value)}
              className="text-sm" disabled={actionLoading === 'add'}>
              <option value="tcp">TCP</option>
              <option value="udp">UDP</option>
              <option value="">Any</option>
            </select>
            <input placeholder="DPort (optional)" value={port} onChange={e => setPort(e.target.value)}
              className="w-24 text-sm font-mono" disabled={actionLoading === 'add'} />
            <button type="button" onClick={addRule} disabled={actionLoading === 'add'} className="btn btn-sm btn-primary">
              {actionLoading === 'add' ? 'Adding...' : '+ Add Raw Rule'}
            </button>
          </div>
          {msg && <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>{msg}</p>}
        </div>
      ) : null}

      {fw ? (
        <div className="card p-0 overflow-hidden">
          {filteredRules.length > 0 ? (
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  {activeTable === 'filter' && <><th className="text-left py-2 px-3">Action</th><th className="text-left py-2 px-3">Chain</th><th className="text-left py-2 px-3">Protocol</th><th className="text-left py-2 px-3">Port</th><th className="text-left py-2 px-3">From</th></>}
                  {activeTable === 'nat' && <><th className="text-left py-2 px-3">Chain</th><th className="text-left py-2 px-3">Target</th><th className="text-left py-2 px-3">Protocol</th><th className="text-left py-2 px-3">DPort</th><th className="text-left py-2 px-3">To</th></>}
                  {activeTable === 'mangle' && <><th className="text-left py-2 px-3">Chain</th><th className="text-left py-2 px-3">Target</th><th className="text-left py-2 px-3">Protocol</th><th className="text-left py-2 px-3">DPort</th><th className="text-left py-2 px-3">Mark/TOS</th></>}
                  {activeTable === 'raw' && <><th className="text-left py-2 px-3">Chain</th><th className="text-left py-2 px-3">Target</th><th className="text-left py-2 px-3">Protocol</th><th className="text-left py-2 px-3">DPort</th></>}
                  <th className="text-right py-2 px-3" style={{ width: advancedMode ? 130 : 130 }}></th>
                </tr>
              </thead>
              <tbody>
                {filteredRules.map((r: any, i: number) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--border-light)' }}>
                    {activeTable === 'filter' && <>
                      <td className="py-2 px-3">
                        <span className={'badge ' + (r.action === 'ALLOW' || r.action === 'ACCEPT' ? 'badge-green' : 'badge-red')}>{r.action}</span>
                      </td>
                      <td className="py-2 px-3 font-mono text-xs">{r.chain || '-'}</td>
                      <td className="py-2 px-3 font-mono text-xs">{r.protocol || '-'}</td>
                      <td className="py-2 px-3 font-mono">{r.port || '*'}</td>
                      <td className="py-2 px-3 text-xs" style={{ color: 'var(--text-secondary)' }}>{r.from || 'Anywhere'}</td>
                    </>}
                    {activeTable === 'nat' && <>
                      <td className="py-2 px-3 font-mono text-xs">{r.chain || '-'}</td>
                      <td className="py-2 px-3"><span className={'badge ' + (r.action === 'DNAT' || r.action === 'SNAT' ? 'badge-blue' : 'badge')}>{r.action || '-'}</span></td>
                      <td className="py-2 px-3 font-mono text-xs">{r.protocol || '-'}</td>
                      <td className="py-2 px-3 font-mono">{r.port || '*'}</td>
                      <td className="py-2 px-3 text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>{r.to_destination || r.to_source || '-'}</td>
                    </>}
                    {activeTable === 'mangle' && <>
                      <td className="py-2 px-3 font-mono text-xs">{r.chain || '-'}</td>
                      <td className="py-2 px-3"><span className="badge">{r.action || '-'}</span></td>
                      <td className="py-2 px-3 font-mono text-xs">{r.protocol || '-'}</td>
                      <td className="py-2 px-3 font-mono">{r.port || '*'}</td>
                      <td className="py-2 px-3 text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>{r.set_mark || r.set_xmark || r.set_tos || '-'}</td>
                    </>}
                    {activeTable === 'raw' && <>
                      <td className="py-2 px-3 font-mono text-xs">{r.chain || '-'}</td>
                      <td className="py-2 px-3"><span className="badge">{r.action || '-'}</span></td>
                      <td className="py-2 px-3 font-mono text-xs">{r.protocol || '-'}</td>
                      <td className="py-2 px-3 font-mono">{r.port || '*'}</td>
                    </>}
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {activeTable === 'filter' && <>
                        <button type="button" onClick={() => setEditModal({ oldPort: r.port || '0', oldProtocol: r.protocol || 'tcp', oldTable: r.table || 'filter', oldChain: r.chain || '', port: r.port || '', protocol: r.protocol || 'tcp', action: r.action || 'ALLOW', table: r.table || 'filter', chain: r.chain || '' })}
                          disabled={!!(actionLoading && actionLoading.startsWith('del:'))}
                          className="btn btn-sm mr-1">Edit</button>
                        <button type="button" onClick={() => setConfirmDelete({ port: r.port || '0', protocol: r.protocol || 'tcp', table: r.table || 'filter', chain: r.chain || '' })}
                          disabled={actionLoading === 'del:' + (r.port || '0') + '/' + (r.protocol || 'tcp')}
                          className="btn btn-sm btn-danger">
                          {actionLoading === 'del:' + (r.port || '0') + '/' + (r.protocol || 'tcp') ? '...' : 'Delete'}
                        </button>
                      </>}
                      {activeTable !== 'filter' && <>
                        <button type="button" onClick={() => setConfirmDelete({ port: r.port || '0', protocol: r.protocol || 'tcp', table: activeTable, chain: r.chain || '' })}
                          disabled={actionLoading === 'del:' + (r.port || '0') + '/' + (r.protocol || 'tcp')}
                          className="btn btn-sm btn-danger">
                          {actionLoading === 'del:' + (r.port || '0') + '/' + (r.protocol || 'tcp') ? '...' : 'Delete'}
                        </button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="text-center py-8" style={{ color: 'var(--text-secondary)' }}>
              <p>{(fw.rules || []).length === 0 ? 'No firewall rules yet' : 'No rules match your search'}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="card p-5 text-center" style={{ color: 'var(--text-secondary)' }}>
          <p>No firewall data yet.</p>
          <p className="text-xs mt-1">Click Refresh to pull firewall status.</p>
        </div>
      )}
    </div>
  );
}

/* ─── INSTALL TAB ──────────────────────────────────────────────────────── */
function InstallTab({ agentId }: { agentId: string }) {
  const [script, setScript] = useState('');
  const [quickCmd, setQuickCmd] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const generate = async () => {
    setLoading(true);
    try {
      const r = await API.fetch(`/api/agents/${agentId}/install-script`, { method: 'POST' });
      if (r) { setScript(r.install_script); setQuickCmd(r.quick_command); }
    } catch {}
    setLoading(false);
  };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {} };

  return (
    <div className="card p-5 mt-4">
      <h3 className="font-semibold mb-4">📦 One-Click Agent Install</h3>
      <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>Generate an install script for this VPS. Run it as root on the target server.</p>
      {!script && <button onClick={generate} disabled={loading} className="btn btn-primary">{loading ? 'Generating...' : '🔧 Generate Install Script'}</button>}
      {quickCmd && (
        <div className="card p-3 mt-4" style={{ background: 'var(--bg)' }}>
          <div className="flex justify-between items-center mb-2">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Quick command (run as root):</span>
            <button onClick={() => copy(quickCmd)} className="btn btn-sm">{copied ? 'Copied!' : 'Copy'}</button>
          </div>
          <code className="text-xs break-all font-mono" style={{ color: 'var(--green)' }}>{quickCmd}</code>
        </div>
      )}
      {script && (
        <div className="mt-4">
          <div className="flex justify-between items-center mb-2">
            <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Install script:</span>
            <button onClick={() => copy(script)} className="btn btn-sm">{copied ? 'Copied!' : '📋 Copy'}</button>
          </div>
          <pre className="terminal p-3 max-h-96 overflow-auto whitespace-pre-wrap text-xs">{script}</pre>
        </div>
      )}
    </div>
  );
}

/* ─── SSH LOGS ─────────────────────────────────────────────────────────── */
function SSHLogs() {
  const [logs, setLogs] = useState<any[]>([]);
  const [attacks, setAttacks] = useState<any[]>([]);
  const [tab, setTab] = useState<'attacks' | 'logs'>('attacks');
  useEffect(() => {
    API.fetch('/api/ssh-logs/attacks').then(setAttacks);
    API.fetch('/api/ssh-logs').then(setLogs);
  }, []);

  return (
    <div>
      <h2 className="text-lg font-semibold mb-4">🔐 SSH Security</h2>
      <div className="flex gap-2 mb-4">
        <button onClick={() => setTab('attacks')} className={`btn btn-sm ${tab === 'attacks' ? 'btn-primary' : ''}`}>Top Attackers</button>
        <button onClick={() => setTab('logs')} className={`btn btn-sm ${tab === 'logs' ? 'btn-primary' : ''}`}>All Logs</button>
      </div>
      {tab === 'attacks' && (
        <div className="card p-4">
          <div className="table-wrap">
            <table><thead><tr><th>IP</th><th className="text-right">Attempts</th><th>Users</th><th className="text-right">Last Seen</th></tr></thead>
              <tbody>{(Array.isArray(attacks) ? attacks : []).map(a => <tr key={a.ip}>
                <td className="font-mono" style={{ color: 'var(--red)' }}>{a.ip}</td>
                <td className="text-right font-semibold">{a.attempts}</td>
                <td style={{ color: 'var(--text-secondary)' }}>{a.users}</td>
                <td className="text-right text-xs" style={{ color: 'var(--text-tertiary)' }}>{new Date(a.last_seen).toLocaleString()}</td>
              </tr>)}</tbody></table>
            {(!attacks || attacks.length === 0) && <p className="text-center py-4" style={{ color: 'var(--text-secondary)' }}>No attacks detected</p>}
          </div>
        </div>
      )}
      {tab === 'logs' && (
        <div className="card p-4">
          <div className="table-wrap">
            <table><thead><tr><th>Agent</th><th>IP</th><th>User</th><th className="text-center">Status</th><th className="text-right">Time</th></tr></thead>
              <tbody>{(Array.isArray(logs) ? logs : []).map(l => <tr key={l.id}>
                <td>{l.agent_id}</td><td className="font-mono text-xs">{l.ip}</td>
                <td>{l.username || '-'}</td>
                <td className="text-center"><span className={`badge ${l.status === 'failed' ? 'badge-red' : 'badge-green'}`}>{l.status}</span></td>
                <td className="text-right text-xs" style={{ color: 'var(--text-tertiary)' }}>{new Date(l.last_seen).toLocaleString()}</td>
              </tr>)}</tbody></table>
            {(!logs || logs.length === 0) && <p className="text-center py-4" style={{ color: 'var(--text-secondary)' }}>No logs yet</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── SETTINGS ─────────────────────────────────────────────────────────── */
/* ─── VERSION HISTORY ──────────────────────────────────────────────────── */
function VersionHistory() {
  const [versions, setVersions] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    API.fetch('/api/versions').then(data => {
      if (Array.isArray(data)) setVersions(data);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  return (
    <div className="card p-5 mb-6">
      <h3 className="font-semibold mb-3">Version History</h3>
      {loading ? (
        <div className="skeleton h-20 w-full" />
      ) : versions.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No version history.</p>
      ) : (
        <div className="space-y-2">
          {versions.map(v => (
            <div key={v.version} className="rounded-lg overflow-hidden"
              style={{ border: '1px solid var(--border-light)' }}>
              <button
                onClick={() => setExpanded(expanded === v.version ? null : v.version)}
                className="w-full flex items-center justify-between p-3 text-left"
                style={{ background: 'var(--bg)' }}>
                <div>
                  <span className="font-semibold text-sm">{v.version}</span>
                  <span className="text-xs ml-2" style={{ color: 'var(--text-secondary)' }}>
                    {v.date}
                  </span>
                </div>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"
                  style={{ transform: expanded === v.version ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}>
                  <path d="M4.427 6.427a.25.25 0 0 1 .354 0L8 9.646l3.219-3.219a.25.25 0 0 1 .354.354l-3.396 3.396a.25.25 0 0 1-.354 0L4.427 6.781a.25.25 0 0 1 0-.354Z"/>
                </svg>
              </button>
              {expanded === v.version && (
                <div className="px-3 pb-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
                  {v.description}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Settings() {
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passMsg, setPassMsg] = useState('');
  const [passErr, setPassErr] = useState('');

  // ── Panel URL ──
  const [panelUrl, setPanelUrl] = useState('');
  const [panelUrlMsg, setPanelUrlMsg] = useState('');
  const [panelUrlErr, setPanelUrlErr] = useState('');

  // ── Telegram ──
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgConfigured, setTgConfigured] = useState(false);
  const [tgMsg, setTgMsg] = useState('');
  const [tgErr, setTgErr] = useState('');
  const [tgLoading, setTgLoading] = useState(true);

  // ── 2FA ──
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpLoading, setTotpLoading] = useState(true);
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qr_data_url: string } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [totpMsg, setTotpMsg] = useState('');
  const [totpErr, setTotpErr] = useState('');
  const [totpDisableCode, setTotpDisableCode] = useState('');

  useEffect(() => {
    API.fetch('/api/settings/telegram').then(data => {
      if (data && !data.error) {
        setTgToken(data.bot_token || '');
        setTgChatId(data.chat_id || '');
        setTgConfigured(data.configured || false);
      }
    }).catch(() => {}).finally(() => setTgLoading(false));
    API.fetch('/api/auth/me').then(data => {
      if (data) setTotpEnabled(data.totp_enabled || false);
    }).catch(() => {}).finally(() => setTotpLoading(false));
    API.fetch('/api/settings/panel-url').then(data => {
      if (data && !data.error) setPanelUrl(data.panel_url || '');
    }).catch(() => {});
  }, []);

  const saveTelegram = async () => {
    setTgMsg(''); setTgErr('');
    if (!tgToken.trim() || !tgChatId.trim()) { setTgErr('Both fields required'); return; }
    try {
      const res = await API.fetch('/api/settings/telegram', {
        method: 'PUT',
        body: JSON.stringify({ bot_token: tgToken.trim(), chat_id: tgChatId.trim() }),
      });
      if (res?.error) { setTgErr(res.error); return; }
      setTgConfigured(true);
      setTgMsg('Telegram config saved!');
    } catch { setTgErr('Failed to save'); }
  };

  const changePassword = async () => {
    setPassMsg(''); setPassErr('');
    if (!curPass || !newPass || !confirmPass) { setPassErr('All fields required'); return; }
    if (newPass !== confirmPass) { setPassErr('Passwords do not match'); return; }
    if (newPass.length < 6) { setPassErr('Min 6 characters'); return; }
    try {
      const res = await API.fetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ current_password: curPass, new_password: newPass }) });
      if (res?.error) { setPassErr(res.error); return; }
      setPassMsg('Password changed!');
      setCurPass(''); setNewPass(''); setConfirmPass('');
    } catch { setPassErr('Failed'); }
  };

  const startTotpSetup = async () => {
    setTotpMsg(''); setTotpErr(''); setTotpSetup(null);
    try {
      const res = await API.fetch('/api/auth/totp/setup', { method: 'POST' });
      if (res?.error) { setTotpErr(res.error); return; }
      setTotpSetup(res);
    } catch { setTotpErr('Failed to generate 2FA secret'); }
  };

  const verifyTotpSetup = async () => {
    if (!totpSetup) return;
    setTotpMsg(''); setTotpErr('');
    try {
      const res = await API.fetch('/api/auth/totp/verify', {
        method: 'POST', body: JSON.stringify({ secret: totpSetup.secret, code: totpVerifyCode }),
      });
      if (res?.error) { setTotpErr(res.error); return; }
      setTotpEnabled(true);
      setTotpSetup(null);
      setTotpVerifyCode('');
      setTotpMsg('2FA enabled successfully!');
    } catch { setTotpErr('Verification failed'); }
  };

  const disableTotp = async () => {
    setTotpMsg(''); setTotpErr('');
    try {
      const res = await API.fetch('/api/auth/totp/disable', {
        method: 'POST', body: JSON.stringify({ code: totpDisableCode }),
      });
      if (res?.error) { setTotpErr(res.error); return; }
      setTotpEnabled(false);
      setTotpDisableCode('');
      setTotpMsg('2FA disabled');
    } catch { setTotpErr('Failed to disable'); }
  };

  return (
    <div style={{ maxWidth: 600 }}>
      <h2 className="text-lg font-semibold mb-4">Settings</h2>

      <div className="card p-5 mb-6">
        <h3 className="font-semibold mb-3">Password</h3>
        <input type="password" placeholder="Current password" value={curPass} onChange={e => setCurPass(e.target.value)}
          className="w-full mb-2 text-sm" />
        <input type="password" placeholder="New password (min 6)" value={newPass} onChange={e => setNewPass(e.target.value)}
          className="w-full mb-2 text-sm" />
        <input type="password" placeholder="Confirm new password" value={confirmPass} onChange={e => setConfirmPass(e.target.value)}
          className="w-full mb-3 text-sm" onKeyDown={e => e.key === 'Enter' && changePassword()} />
        {passErr && <p className="text-sm mb-2" style={{ color: 'var(--red)' }}>{passErr}</p>}
        {passMsg && <p className="text-sm mb-2" style={{ color: 'var(--green)' }}>{passMsg}</p>}
        <button onClick={changePassword} className="btn btn-primary">Change Password</button>
      </div>

      {/* 2FA */}
      <div className="card p-5 mb-6">
        <h3 className="font-semibold mb-3">Two-Factor Authentication (2FA)</h3>
        {totpLoading ? (
          <div className="skeleton h-12 w-full" />
        ) : totpSetup ? (
          <div className="text-center">
            <p className="text-sm mb-3" style={{ color: 'var(--text-secondary)' }}>
              Scan this QR code with Google Authenticator or Authy
            </p>
            <img src={totpSetup.qr_data_url} alt="2FA QR Code" className="mx-auto mb-3"
              style={{ width: 180, height: 180, imageRendering: 'pixelated', borderRadius: 8 }} />
            <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
              Scan the QR code with your authenticator app
            </p>
            <input type="text" inputMode="numeric" placeholder="Enter 6-digit code" value={totpVerifyCode}
              onChange={e => setTotpVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full mb-2 text-sm text-center text-lg tracking-widest font-mono" />
            {totpErr && <p className="text-sm mb-2" style={{ color: 'var(--red)' }}>{totpErr}</p>}
            <div className="flex gap-2 justify-center">
              <button onClick={verifyTotpSetup} disabled={totpVerifyCode.length < 6}
                className="btn btn-primary">Verify & Enable</button>
              <button onClick={() => setTotpSetup(null)} className="btn">Cancel</button>
            </div>
          </div>
        ) : totpEnabled ? (
          <div>
            <div className="flex items-center gap-2 mb-3">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--green)' }} />
              <span className="text-sm font-medium" style={{ color: 'var(--green)' }}>2FA is enabled</span>
            </div>
            <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
              To disable, enter your current 2FA code
            </p>
            <div className="flex gap-2">
              <input type="text" inputMode="numeric" placeholder="000000" value={totpDisableCode}
                onChange={e => setTotpDisableCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="text-sm w-32 text-center font-mono" />
              <button onClick={disableTotp} disabled={totpDisableCode.length < 6}
                className="btn btn-danger">Disable</button>
            </div>
            {totpErr && <p className="text-sm mt-2" style={{ color: 'var(--red)' }}>{totpErr}</p>}
          </div>
        ) : (
          <div>
            <p className="text-sm mb-3" style={{ color: 'var(--text-secondary)' }}>
              2FA adds an extra layer of security. After enabling, you'll need a code from your authenticator app to log in.
            </p>
            <button onClick={startTotpSetup} className="btn btn-primary">Enable 2FA</button>
            {totpErr && <p className="text-sm mt-2" style={{ color: 'var(--red)' }}>{totpErr}</p>}
          </div>
        )}
        {totpMsg && <p className="text-sm mt-2" style={{ color: 'var(--green)' }}>{totpMsg}</p>}
      </div>

      {/* Panel URL */}
      <div className="card p-5 mb-6">
        <h3 className="font-semibold mb-3">Panel URL</h3>
        <p className="text-sm mb-2" style={{ color: 'var(--text-secondary)' }}>
          Used for agent download commands and install scripts. Leave empty to auto-detect.
        </p>
        <input type="url" placeholder="https://tudominio.com" value={panelUrl}
          onChange={e => setPanelUrl(e.target.value)}
          className="w-full mb-3 text-sm" />
        {panelUrlErr && <p className="text-sm mb-2" style={{ color: 'var(--red)' }}>{panelUrlErr}</p>}
        {panelUrlMsg && <p className="text-sm mb-2" style={{ color: 'var(--green)' }}>{panelUrlMsg}</p>}
        <button onClick={async () => {
          setPanelUrlMsg(''); setPanelUrlErr('');
          try {
            const res = await API.fetch('/api/settings/panel-url', {
              method: 'PUT',
              body: JSON.stringify({ panel_url: panelUrl.trim() }),
            });
            if (res?.error) { setPanelUrlErr(res.error); return; }
            setPanelUrlMsg('Saved!');
          } catch { setPanelUrlErr('Failed to save'); }
        }} className="btn btn-primary">Save</button>
      </div>

      <div className="card p-5 mb-6">
        <h3 className="font-semibold mb-3">Telegram Alerts</h3>
        <p className="text-sm mb-2" style={{ color: 'var(--text-secondary)' }}>
          1. Create bot with <code className="badge">@BotFather</code><br/>
          2. Get bot token<br/>
          3. Start chat, send <code className="badge">/start</code><br/>
          4. Get Chat ID: <code className="badge">https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code>
        </p>
        {tgLoading ? (
          <div className="skeleton h-20 w-full" />
        ) : (
          <>
            <div className="flex items-center gap-2 mb-3">
              <span className={`w-2.5 h-2.5 rounded-full ${tgConfigured ? 'bg-green-500' : 'bg-red-500'}`} />
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {tgConfigured ? 'Configured' : 'Not configured'}
              </span>
            </div>
            <input type="password" placeholder="Bot Token" value={tgToken} onChange={e => setTgToken(e.target.value)}
              className="w-full mb-2 text-sm font-mono" />
            <input placeholder="Chat ID" value={tgChatId} onChange={e => setTgChatId(e.target.value)}
              className="w-full mb-3 text-sm font-mono" />
            {tgErr && <p className="text-sm mb-2" style={{ color: 'var(--red)' }}>{tgErr}</p>}
            {tgMsg && <p className="text-sm mb-2" style={{ color: 'var(--green)' }}>{tgMsg}</p>}
            <div className="flex gap-2">
              <button onClick={saveTelegram} className="btn btn-primary">Save</button>
              <button onClick={async () => {
                setTgMsg(''); setTgErr('');
                try {
                  const res = await API.fetch('/api/settings/telegram/test', { method: 'POST' });
                  if (res?.error) {
                    let msg = res.error;
                    if (res.tip) msg += `\nTip: ${res.tip}`;
                    if (res.telegram_response?.description) msg += `\n${res.telegram_response.description}`;
                    setTgErr(msg);
                    return;
                  }
                  setTgMsg('Test message sent! Check your Telegram.');
                } catch { setTgErr('Test failed'); }
              }} className="btn">Test</button>
            </div>
          </>
        )}
      </div>

      <VersionHistory />

      <div className="card p-5">
        <h3 className="font-semibold mb-3">Info</h3>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>VPSGuard — Go agent + Node.js backend + React frontend. Tokens stored hashed (bcrypt).</p>
      </div>
    </div>
  );
}
