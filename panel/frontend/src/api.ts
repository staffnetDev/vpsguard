const API = {
  _token: '',

  get token() { return this._token || '' },
  set token(v: string) { this._token = v },

  _headers(headers?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json', ...headers };
    if (this._token) h['Authorization'] = 'Bearer ' + this._token;
    return h;
  },

  async checkAuth(): Promise<boolean> {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include', headers: this._headers() });
      if (res.status === 401) return false;
      return res.ok;
    } catch {
      return false;
    }
  },

  async fetch(path: string, opts?: RequestInit) {
    try {
      const res = await fetch(path, {
        ...opts,
        credentials: 'include',
        headers: this._headers(opts?.headers as Record<string, string> | undefined),
      });
      if (res.status === 401) { this._token = ''; window.location.reload(); return null; }
      const text = await res.text();
      try { return JSON.parse(text); } catch { return { error: text }; }
    } catch (e: any) {
      return { error: e?.message || 'Network error' };
    }
  }
};

export default API;
