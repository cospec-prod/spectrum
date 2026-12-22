// Sessions: a random token in an HttpOnly cookie (web) or a Bearer header (app).
// Only the SHA-256 of the token is stored, so a database leak can't be replayed.
import { randomToken, sha256, now } from './crypto.js';
import { unauthorized, forbidden, tooMany } from './http.js';

const COOKIE = 'sp_session';
const SESSION_DAYS = 60;

export async function createSession(env, userId, req) {
  const token = randomToken(32);
  const t = now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES (?,?,?,?,?)')
    .bind(await sha256(token), userId, t, t + SESSION_DAYS * 864e5, (req.headers.get('user-agent') || '').slice(0, 200))
    .run();
  return token;
}

export function sessionCookie(token, req) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}
export function clearCookie(req) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function readToken(req) {
  const h = req.headers.get('authorization') || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  // WebSockets can't set headers from the browser/app, so they may pass ?token=
  if (req.headers.get('upgrade') === 'websocket') {
    const q = new URL(req.url).searchParams.get('token');
    if (q) return q;
  }
  const c = req.headers.get('cookie') || '';
  const m = c.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{64})'));
  return m ? m[1] : null;
}

// Returns {id, role, status, ...} or null.
export async function currentUser(env, req) {
  const token = readToken(req);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const th = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.role, u.status, u.email, u.phone, u.plus_until, s.expires_at, s.token_hash, u.last_seen
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
  ).bind(th).first();
  if (!row) return null;
  const t = now();
  if (row.expires_at < t) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(th).run();
    return null;
  }
  if (row.status !== 'active') return null;
  if (!row.last_seen || t - row.last_seen > 5 * 60e3) {
    await env.DB.prepare('UPDATE users SET last_seen = ? WHERE id = ?').bind(t, row.id).run();
  }
  return row;
}

export async function requireUser(ctx) {
  if (!ctx.user) throw unauthorized();
  return ctx.user;
}
export async function requireAdmin(ctx) {
  if (!ctx.user) throw unauthorized();
  if (ctx.user.role !== 'admin') throw forbidden('Admins only');
  return ctx.user;
}

// Fixed-window rate limit. key e.g. "login:ip:1.2.3.4"
export async function rateLimit(env, key, limit, windowMs) {
  const t = now();
  const row = await env.DB.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || row.reset_at < t) {
    await env.DB.prepare('INSERT OR REPLACE INTO rate_limits (key, count, reset_at) VALUES (?,?,?)').bind(key, 1, t + windowMs).run();
    return;
  }
  if (row.count >= limit) throw tooMany();
  await env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
}

export const clientIp = (req) => req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'local';
