// Supabase Auth + data (protected by row level security) and the LYRICFORGE worker.
(function () {
  const cfg = window.LF_CONFIG, KEY = 'lf.session';
  const trim = (u) => (u || '').replace(/\/$/, '');
  const ready = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && cfg.apiUrl);
  const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  let session = store.get(KEY), refreshing = null, guesting = null;
  const keep = (s) => { session = s && s.access_token ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + (s.expires_in || 3600) * 1000, email: s.user?.email || s.email || session?.email, anon: s.user ? !!s.user.is_anonymous : (s.anon ?? !!session?.anon) } : null; store.set(KEY, session); };

  async function call(url, { method = 'GET', headers = {}, body, timeout = 20000 } = {}) {
    if (!ready) throw new Error('This copy of LYRICFORGE is not connected to its server yet.');
    let r;
    try { r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout) }); }
    catch (e) { throw new Error(e.name === 'TimeoutError' ? 'The request timed out.' : 'No connection to the server.'); }
    const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null; } catch {}
    if (!r.ok) throw Object.assign(new Error(d?.error_description || d?.msg || d?.message || (typeof d?.error === 'string' && d.error) || `Request failed (${r.status}).`), { status: r.status });
    return d;
  }
  const auth = (path, body, method = 'POST', token) => call(`${trim(cfg.supabaseUrl)}/auth/v1/${path}`, { method, body, headers: { apikey: cfg.supabaseAnonKey, ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  async function token() {
    if (!session) throw new Error('Sign in to continue.');
    if (Date.now() > session.expires_at - 60000) {
      refreshing = refreshing || auth('token?grant_type=refresh_token', { refresh_token: session.refresh_token }).then(keep, (e) => { if (e.status) keep(null); throw e; }).finally(() => { refreshing = null; });
      await refreshing;
    }
    return session.access_token;
  }
  const db = async (path, o = {}) => call(`${trim(cfg.supabaseUrl)}/rest/v1/${path}`, { ...o, headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${await token()}`, Prefer: 'return=representation', ...o.headers } });
  const worker = async (path, o = {}) => call(`${trim(cfg.apiUrl)}/api/${path}`, { ...o, headers: { Authorization: `Bearer ${await token()}` } });

  window.Api = {
    ready, store,
    get user() { return session; },
    fromUrl() { // email confirmation and password recovery links
      const p = new URLSearchParams(location.hash.slice(1));
      if (!p.get('access_token')) return null;
      keep({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_in: +p.get('expires_in') });
      const type = p.get('type'); history.replaceState(null, '', location.pathname + '#/settings');
      auth('user', null, 'GET', session.access_token).then((u) => { session.email = u.email; session.anon = !!u.is_anonymous; store.set(KEY, session); });
      return type || 'signup';
    },
    // Guest accounts: a real Supabase user with no email, so nobody has to register before using the app.
    get guest() { return !!(session && session.anon); },
    async ensure() {
      if (session) return session;
      if (!ready) throw new Error('This copy of LYRICFORGE is not connected to its server yet.');
      guesting = guesting || auth('signup', {}).then(keep, (e) => { throw new Error(/anonymous/i.test(e.message) ? 'Guest access is switched off. Turn on "Allow anonymous sign-ins" in Supabase, or sign in.' : e.message); }).finally(() => { guesting = null; });
      await guesting;
      return session;
    },
    // Turn the current guest into a full account; songs stay attached because the user id does not change.
    async upgrade(email, password) {
      const t = await token();
      await auth('user?redirect_to=' + encodeURIComponent(location.origin + location.pathname), { email, password }, 'PUT', t);
      const u = await auth('user', null, 'GET', t);
      session.email = u.email || email; session.anon = !!u.is_anonymous; store.set(KEY, session);
      return !session.anon; // false = a confirmation email is still pending
    },
    async signUp(email, password) { const d = await auth('signup?redirect_to=' + encodeURIComponent(location.origin + location.pathname), { email, password }); if (d.access_token) keep(d); return !!d.access_token; },
    async signIn(email, password) { keep(await auth('token?grant_type=password', { email, password })); },
    async signOut() { try { await auth('logout', null, 'POST', await token()); } catch {} keep(null); },
    recover: (email) => auth('recover?redirect_to=' + encodeURIComponent(location.origin + location.pathname), { email }),
    async password(password) { await auth('user', { password }, 'PUT', await token()); },
    projects: () => db('projects?select=*&order=updated_at.desc'),
    create: async (row) => (await db('projects', { method: 'POST', body: row }))[0],
    update: async (id, row) => (await db(`projects?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: row }))[0],
    remove: (id) => db(`projects?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }),
    generate: (body) => worker('generate', { method: 'POST', body, timeout: 75000 }),
    me: () => worker('me'),
    async deleteAccount() { await worker('account', { method: 'DELETE' }); keep(null); },
    admin: () => worker('admin/overview'),
    saveSettings: (body) => worker('admin/settings', { method: 'PUT', body })
  };
})();
