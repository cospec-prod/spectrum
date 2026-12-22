// Sign up, log in, log out, password reset, account deletion.
import { json, readJson, bad, unauthorized, conflict, HttpError } from '../lib/http.js';
import { createSession, sessionCookie, clearCookie, readToken, requireUser, rateLimit, clientIp } from '../lib/auth.js';
import { id, now, sha256, hashPassword, verifyPassword, sixDigitCode, safeEqual } from '../lib/crypto.js';
import * as v from '../lib/validate.js';
import { parseProfile } from './profile.js';

// Login accepts an email or a mobile number in one field.
function parseLogin(raw) {
  const s = v.str(raw, 'email or mobile number', { required: true, max: 254 });
  if (s.includes('@')) return { kind: 'email', value: v.email(s) };
  return { kind: 'phone', value: v.phone(s) };
}

async function sendCode(env, kind, target, code) {
  if (kind === 'email' && env.RESEND_API_KEY && env.MAIL_FROM) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_FROM, to: target, subject: 'Your Spectrum code: ' + code,
        text: `Your Spectrum password reset code is ${code}. It expires in 15 minutes. If you didn't ask for this, ignore this email.`,
      }),
    });
    if (!r.ok) throw new HttpError(502, "We couldn't send the email. Try again shortly.");
    return 'sent';
  }
  if (kind === 'phone' && env.MSG91_AUTH_KEY && env.MSG91_TEMPLATE_ID) {
    const r = await fetch('https://control.msg91.com/api/v5/flow', {
      method: 'POST',
      headers: { authkey: env.MSG91_AUTH_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ template_id: env.MSG91_TEMPLATE_ID, recipients: [{ mobiles: target.replace('+', ''), code }] }),
    });
    if (!r.ok) throw new HttpError(502, "We couldn't send the SMS. Try again shortly.");
    return 'sent';
  }
  if (env.DEV_MODE === 'true') return 'dev';
  throw new HttpError(503, kind === 'email' ? 'Email sending is not set up yet' : 'SMS sending is not set up yet');
}

export function authRoutes(r) {
  // Every choice for the registration form, so the app never hard-codes them.
  r.get('/api/options', () => v.OPTIONS);

  // Is this email / phone / username free? (for live form checks)
  r.get('/api/auth/check', async (ctx) => {
    await rateLimit(ctx.env, 'check:' + clientIp(ctx.req), 60, 60e3);
    const u = ctx.url;
    const out = {};
    if (u.searchParams.get('email')) {
      const e = v.email(u.searchParams.get('email'));
      out.email_free = !(await ctx.env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(e).first());
    }
    if (u.searchParams.get('phone')) {
      const p = v.phone(u.searchParams.get('phone'));
      out.phone_free = !(await ctx.env.DB.prepare('SELECT 1 FROM users WHERE phone = ?').bind(p).first());
    }
    if (u.searchParams.get('username')) {
      const n = v.username(u.searchParams.get('username'));
      out.username_free = !(await ctx.env.DB.prepare('SELECT 1 FROM profiles WHERE username = ?').bind(n).first());
    }
    return out;
  });

  // Full registration in one request (the app collects it over several screens).
  r.post('/api/auth/register', async (ctx) => {
    const { env, req } = ctx;
    await rateLimit(env, 'register:' + clientIp(req), 10, 3600e3);
    const b = await readJson(req);
    const em = v.email(b.email);
    const ph = v.phone(b.phone);
    if (!em && !ph) throw bad('Add an email or a mobile number', { field: 'email' });
    const pw = v.password(b.password);
    const dob = v.dob(b.dob);
    if (b.agree_terms !== true) throw bad('Please accept the terms and community guidelines', { field: 'agree_terms' });
    const prof = parseProfile(b);
    if (!prof.name) throw bad('Name is required', { field: 'name' });

    if (em && (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(em).first())) throw conflict('An account with this email already exists');
    if (ph && (await env.DB.prepare('SELECT 1 FROM users WHERE phone = ?').bind(ph).first())) throw conflict('An account with this mobile number already exists');
    if (prof.username && (await env.DB.prepare('SELECT 1 FROM profiles WHERE username = ?').bind(prof.username).first())) throw conflict('That username is taken');

    const uid = id('u_');
    const t = now();
    const { hash, salt } = await hashPassword(pw);
    const admins = (env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const role = em && admins.includes(em) ? 'admin' : 'user';
    const phHash = ph ? await sha256(ph) : null;

    const cols = { user_id: uid, dob, updated_at: t, ...prof };
    if (!cols.username) delete cols.username;
    const ck = Object.keys(cols);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, email, phone, phone_hash, pass_hash, pass_salt, role, created_at, last_seen) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(uid, em, ph, phHash, hash, salt, role, t, t),
      env.DB.prepare(`INSERT INTO profiles (${ck.join(',')}) VALUES (${ck.map(() => '?').join(',')})`).bind(...ck.map((k) => cols[k])),
    ]);
    const token = await createSession(env, uid, req);
    return json({ user: { id: uid, role }, token }, 201, { 'set-cookie': sessionCookie(token, req) });
  });

  r.post('/api/auth/login', async (ctx) => {
    const { env, req } = ctx;
    const b = await readJson(req);
    const login = parseLogin(b.login ?? b.email ?? b.phone);
    await rateLimit(env, 'login:ip:' + clientIp(req), 30, 15 * 60e3);
    await rateLimit(env, 'login:acct:' + login.value, 8, 15 * 60e3);
    const u = await env.DB.prepare(`SELECT id, role, status, pass_hash, pass_salt FROM users WHERE ${login.kind} = ?`).bind(login.value).first();
    // Same answer whether the account exists or not.
    const ok = u ? await verifyPassword(String(b.password || ''), u.pass_hash, u.pass_salt) : (await verifyPassword('x', '00', '00'), false);
    if (!ok) throw unauthorized('Wrong email/mobile number or password');
    if (u.status === 'banned') throw new HttpError(403, 'This account has been suspended. Contact support.');
    if (u.status !== 'active') throw unauthorized('Wrong email/mobile number or password');
    const token = await createSession(env, u.id, req);
    return json({ user: { id: u.id, role: u.role }, token }, 200, { 'set-cookie': sessionCookie(token, req) });
  });

  r.post('/api/auth/logout', async (ctx) => {
    const t = readToken(ctx.req);
    if (t) await ctx.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(t)).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie(ctx.req) });
  });

  r.post('/api/auth/logout-all', async (ctx) => {
    const u = await requireUser(ctx);
    await ctx.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie(ctx.req) });
  });

  // Step 1 of reset: send a 6-digit code by email or SMS.
  r.post('/api/auth/forgot', async (ctx) => {
    const { env, req } = ctx;
    const b = await readJson(req);
    const login = parseLogin(b.login);
    await rateLimit(env, 'forgot:' + login.value, 3, 15 * 60e3);
    await rateLimit(env, 'forgot:ip:' + clientIp(req), 10, 3600e3);
    const u = await env.DB.prepare(`SELECT id FROM users WHERE ${login.kind} = ? AND status = 'active'`).bind(login.value).first();
    const out = { ok: true, message: `If an account exists, we've sent a code to your ${login.kind === 'email' ? 'email' : 'phone'}.` };
    if (!u) return out;
    const code = sixDigitCode();
    await env.DB.prepare('INSERT OR REPLACE INTO codes (target, purpose, code_hash, attempts, expires_at) VALUES (?,?,?,?,?)')
      .bind(login.value, 'reset', await sha256(code), 0, now() + 15 * 60e3).run();
    const how = await sendCode(env, login.kind, login.value, code);
    if (how === 'dev') out.dev_code = code; // only when DEV_MODE is on
    return out;
  });

  // Step 2: code + new password.
  r.post('/api/auth/reset', async (ctx) => {
    const { env } = ctx;
    const b = await readJson(ctx.req);
    const login = parseLogin(b.login);
    const pw = v.password(b.password);
    const row = await env.DB.prepare("SELECT code_hash, attempts, expires_at FROM codes WHERE target = ? AND purpose = 'reset'").bind(login.value).first();
    if (!row || row.expires_at < now() || row.attempts >= 5) throw bad('That code has expired. Ask for a new one.');
    const ok = safeEqual(await sha256(String(b.code || '').trim()), row.code_hash);
    if (!ok) {
      await env.DB.prepare("UPDATE codes SET attempts = attempts + 1 WHERE target = ? AND purpose = 'reset'").bind(login.value).run();
      throw bad('Wrong code');
    }
    const u = await env.DB.prepare(`SELECT id FROM users WHERE ${login.kind} = ?`).bind(login.value).first();
    if (!u) throw bad('Wrong code');
    const { hash, salt } = await hashPassword(pw);
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').bind(hash, salt, u.id),
      env.DB.prepare(`UPDATE users SET ${login.kind}_verified = 1 WHERE id = ?`).bind(u.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
      env.DB.prepare("DELETE FROM codes WHERE target = ? AND purpose = 'reset'").bind(login.value),
    ]);
    return { ok: true, message: 'Password changed. Log in with your new password.' };
  });

  r.post('/api/me/password', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const row = await ctx.env.DB.prepare('SELECT pass_hash, pass_salt FROM users WHERE id = ?').bind(u.id).first();
    if (!(await verifyPassword(String(b.current_password || ''), row.pass_hash, row.pass_salt))) throw bad('Current password is wrong', { field: 'current_password' });
    const { hash, salt } = await hashPassword(v.password(b.new_password));
    const keep = readToken(ctx.req);
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').bind(hash, salt, u.id),
      ctx.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(u.id, await sha256(keep)),
    ]);
    return { ok: true };
  });

  // Add or change email / phone on the account.
  r.patch('/api/me/account', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const row = await ctx.env.DB.prepare('SELECT pass_hash, pass_salt, email, phone FROM users WHERE id = ?').bind(u.id).first();
    if (!(await verifyPassword(String(b.password || ''), row.pass_hash, row.pass_salt))) throw bad('Password is wrong', { field: 'password' });
    const em = 'email' in b ? v.email(b.email) : row.email;
    const ph = 'phone' in b ? v.phone(b.phone) : row.phone;
    if (!em && !ph) throw bad('Keep at least an email or a mobile number');
    if (em && em !== row.email && (await ctx.env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(em).first())) throw conflict('That email is already used');
    if (ph && ph !== row.phone && (await ctx.env.DB.prepare('SELECT 1 FROM users WHERE phone = ?').bind(ph).first())) throw conflict('That number is already used');
    await ctx.env.DB.prepare(
      'UPDATE users SET email = ?, phone = ?, phone_hash = ?, email_verified = CASE WHEN ? = email THEN email_verified ELSE 0 END, phone_verified = CASE WHEN ? = phone THEN phone_verified ELSE 0 END WHERE id = ?'
    ).bind(em, ph, ph ? await sha256(ph) : null, em, ph, u.id).run();
    return { ok: true, email: em, phone: ph };
  });

  // Delete account: removes the user and everything that cascades from them, plus their files.
  r.del('/api/me', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const row = await ctx.env.DB.prepare('SELECT pass_hash, pass_salt FROM users WHERE id = ?').bind(u.id).first();
    if (!(await verifyPassword(String(b.password || ''), row.pass_hash, row.pass_salt))) throw bad('Password is wrong', { field: 'password' });
    const files = await ctx.env.DB.prepare('SELECT key FROM media WHERE owner_id = ?').bind(u.id).all();
    const keys = files.results.map((f) => f.key);
    for (let i = 0; i < keys.length; i += 500) await ctx.env.MEDIA.delete(keys.slice(i, i + 500));
    await ctx.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(u.id).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie(ctx.req) });
  });
}
