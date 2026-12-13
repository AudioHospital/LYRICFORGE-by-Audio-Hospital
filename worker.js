// LYRICFORGE API — Cloudflare Worker. The Gemini key and Supabase service key live only here.
import { build, BadInput } from './prompts.js';

const EEA = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB'.split(' ');
const MESSAGES = {
  paused: [503, 'Generation is paused by the administrator. Your work is safe.'],
  throttle: [429, 'Too many requests. Wait a minute, then try again.'],
  daily: [429, 'You have used today\'s free generations. They reset at 00:00 UTC.'],
  global: [429, 'LYRICFORGE has reached its shared limit for today. Try again after 00:00 UTC.']
};
class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
    const cors = { 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization,content-type',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', ...(allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}) };
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (origin && !allowed.includes(origin)) return json({ error: 'This site is not allowed to use the API.' }, 403);
    try {
      return json(await route(request, env));
    } catch (e) {
      if (e instanceof BadInput) return json({ error: e.message }, 400);
      if (e instanceof Fail) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  }
};

const svc = (env) => ({ apikey: env.SUPABASE_SERVICE_KEY, ...(env.SUPABASE_SERVICE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` }), 'Content-Type': 'application/json' });
async function rpc(env, name, args) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: svc(env), body: JSON.stringify(args || {}) });
  if (!r.ok) { console.error(name, r.status, await r.text()); throw new Fail(503, 'The database is unavailable. Try again shortly.'); }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
async function who(request, env) {
  const token = request.headers.get('Authorization') || '';
  if (!token.startsWith('Bearer ')) throw new Fail(401, 'Sign in to continue.');
  // Verify the user's token with the public key (a secret key does not reliably accept a user JWT).
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_KEY, Authorization: token } });
  if (!r.ok) { console.error('auth check failed', r.status, (await r.text()).slice(0, 200)); throw new Fail(401, 'Your session expired. Sign in again.'); }
  return r.json();
}

async function route(request, env) {
  const path = new URL(request.url).pathname;
  const m = request.method;
  const user = await who(request, env);
  if (path === '/api/me' && m === 'GET') return rpc(env, 'usage_today', { p_user: user.id });
  if (path === '/api/generate' && m === 'POST') return generate(request, env, user);
  if (path === '/api/account' && m === 'DELETE') {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers: svc(env) });
    if (!r.ok) throw new Fail(502, 'Account could not be deleted. Nothing was changed.');
    return { deleted: true };
  }
  if (path.startsWith('/api/admin/')) {
    const me = await rpc(env, 'usage_today', { p_user: user.id });
    if (!me?.is_admin) throw new Fail(403, 'Administrators only.');
    if (path === '/api/admin/overview' && m === 'GET') return rpc(env, 'admin_overview');
    if (path === '/api/admin/settings' && m === 'PUT') {
      const b = await body(request), p = {};
      const ranges = { daily_limit: [0, 1000], pro_daily_limit: [0, 10000], per_minute: [1, 60], global_daily_cap: [0, 1000000], max_output_tokens: [1024, 32000] };
      for (const [k, [lo, hi]] of Object.entries(ranges)) if (k in b) {
        const n = Number(b[k]);
        if (!Number.isInteger(n) || n < lo || n > hi) throw new BadInput(`${k} must be a whole number from ${lo} to ${hi}.`);
        p[k] = n;
      }
      if ('model' in b) { if (!/^[a-z0-9.\-]{3,60}$/.test(b.model)) throw new BadInput('Model ID looks wrong.'); p.model = b.model; }
      if ('paused' in b) p.paused = !!b.paused;
      await rpc(env, 'admin_save_settings', { p });
      return { saved: true };
    }
  }
  throw new Fail(404, 'Not found.');
}

async function body(request) {
  const raw = await request.text();
  if (raw.length > 20000) throw new BadInput('That request is too large.');
  try { return JSON.parse(raw); } catch { throw new BadInput('Invalid request.'); }
}

async function generate(request, env, user) {
  // Google's terms: unpaid Gemini quota may not serve users in the EEA, Switzerland or the UK.
  if (env.PAID_GEMINI !== 'true' && EEA.includes(request.cf?.country)) throw new Fail(451, 'Free generation is not available in your region yet.');
  const spec = build(await body(request));
  const slot = await rpc(env, 'begin_generation', { p_user: user.id, p_type: spec.type, p_meta: spec.meta });
  if (!slot.ok) throw new Fail(...MESSAGES[slot.reason]);
  const done = (status, error, i = 0, o = 0) => rpc(env, 'finish_generation', { p_id: slot.id, p_status: status, p_error: error, p_in: i, p_out: o });
  let usage = {};
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(slot.model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(Number(env.TIMEOUT_MS) || 60000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: spec.system }] },
        contents: [{ role: 'user', parts: [{ text: spec.prompt }] }],
        generationConfig: { maxOutputTokens: slot.max_output_tokens, responseMimeType: 'application/json', responseSchema: spec.schema }
      })
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      console.error('gemini', res.status, detail);
      if (res.status === 429) throw new Fail(429, 'The AI service is at its quota right now. This attempt was not counted. Try again later.');
      throw Object.assign(new Fail(502, 'The AI service could not complete this. This attempt was not counted.'), { log: `HTTP ${res.status} ${detail}` });
    }
    const data = await res.json();
    usage = data.usageMetadata || {};
    const cand = data.candidates?.[0];
    if (data.promptFeedback?.blockReason || cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT') throw new Fail(422, 'The AI service declined this request. Change the wording and try again.');
    if (cand?.finishReason === 'MAX_TOKENS') throw new Fail(502, 'The song was cut off at the length limit. Choose a shorter length.');
    let result;
    try { result = JSON.parse(cand.content.parts.filter(p => !p.thought).map(p => p.text || '').join('')); } catch { throw new Fail(502, 'The AI returned an unreadable answer. Try again.'); }
    if (!(result.sections?.length || result.hooks?.length || result.changes || result.lines?.length)) throw new Fail(502, 'The AI returned nothing usable. Try again.');
    await done('ok', null, usage.promptTokenCount || 0, (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0));
    return { result, remaining: slot.remaining, limit: slot.limit };
  } catch (e) {
    const timeout = e.name === 'TimeoutError' || e.name === 'AbortError';
    await done('failed', e.log || (timeout ? 'timeout' : e.message), usage.promptTokenCount || 0, usage.candidatesTokenCount || 0).catch(() => {});
    if (timeout) throw new Fail(504, 'The AI took too long. This attempt was not counted.');
    if (e instanceof Fail) throw e;
    throw new Fail(502, 'Could not reach the AI service. This attempt was not counted.');
  }
}
