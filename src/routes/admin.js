// Moderation tools for the safety team (users with role = 'admin').
import { json, readJson, bad, notFound, qint } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import { id, now } from '../lib/crypto.js';
import * as v from '../lib/validate.js';
import { award, notify } from '../lib/core.js';

export function adminRoutes(r) {
  r.get('/api/admin/stats', async (ctx) => {
    await requireAdmin(ctx);
    const day = now() - 86400e3;
    const s = await ctx.env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM users WHERE status = 'active') users,
              (SELECT COUNT(*) FROM users WHERE status = 'active' AND created_at > ?) new_today,
              (SELECT COUNT(*) FROM users WHERE status = 'active' AND last_seen > ?) active_today,
              (SELECT COUNT(*) FROM matches WHERE created_at > ?) matches_today,
              (SELECT COUNT(*) FROM messages WHERE created_at > ?) messages_today,
              (SELECT COUNT(*) FROM reports WHERE status = 'open') open_reports,
              (SELECT COUNT(*) FROM profiles WHERE verify_status = 'pending') pending_verifications,
              (SELECT COUNT(*) FROM profiles WHERE host_status = 'pending') pending_hosts,
              (SELECT COUNT(*) FROM bookings WHERE status = 'confirmed') bookings,
              (SELECT COALESCE(SUM(amount),0) FROM payments WHERE status = 'paid') revenue_paise`
    ).bind(day, day, day, day).first();
    return s;
  });

  r.get('/api/admin/reports', async (ctx) => {
    await requireAdmin(ctx);
    const status = ctx.url.searchParams.get('status') || 'open';
    const rows = await ctx.env.DB.prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM reports r2 WHERE r2.target_type = r.target_type AND r2.target_id = r.target_id) AS times_reported
         FROM reports r WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 100`
    ).bind(status).all();
    return { reports: rows.results };
  });

  r.post('/api/admin/reports/:id', async (ctx) => {
    const a = await requireAdmin(ctx);
    const b = await readJson(ctx.req);
    const status = v.oneOf(b.status, 'status', ['actioned', 'dismissed', 'open'], { required: true });
    const res = await ctx.env.DB.prepare('UPDATE reports SET status = ?, handled_by = ? WHERE id = ?').bind(status, a.id, ctx.params.id).run();
    if (!res.meta.changes) throw notFound();
    return { ok: true };
  });

  // Look at any account in full (for investigating reports).
  r.get('/api/admin/users/:id', async (ctx) => {
    await requireAdmin(ctx);
    const u = await ctx.env.DB.prepare('SELECT id, email, phone, role, status, created_at, last_seen FROM users WHERE id = ?').bind(ctx.params.id).first();
    if (!u) throw notFound();
    const p = await ctx.env.DB.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(ctx.params.id).first();
    const rv = await ctx.env.DB.prepare('SELECT COUNT(*) n, AVG(stars) avg, SUM(stars <= 2) low FROM reviews WHERE subject_id = ?').bind(ctx.params.id).first();
    const rp = await ctx.env.DB.prepare("SELECT reason, COUNT(*) n FROM reports WHERE target_type = 'user' AND target_id = ? GROUP BY reason").bind(ctx.params.id).all();
    const selfie = await ctx.env.DB.prepare("SELECT key FROM media WHERE owner_id = ? AND purpose = 'selfie' ORDER BY created_at DESC LIMIT 1").bind(ctx.params.id).first();
    return { user: u, profile: p, afterglow: rv, reports: rp.results, selfie_url: selfie ? '/media/' + selfie.key : null };
  });

  r.post('/api/admin/users/:id/ban', async (ctx) => {
    await requireAdmin(ctx);
    const b = await readJson(ctx.req);
    const banned = b.banned !== false;
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind(banned ? 'banned' : 'active', ctx.params.id),
      ...(banned ? [ctx.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(ctx.params.id)] : []),
    ]);
    return { ok: true, status: banned ? 'banned' : 'active' };
  });

  r.post('/api/admin/users/:id/verify', async (ctx) => {
    await requireAdmin(ctx);
    const b = await readJson(ctx.req);
    const ok = b.approve !== false;
    await ctx.env.DB.prepare('UPDATE profiles SET verified = ?, verify_status = ? WHERE user_id = ?').bind(ok ? 1 : 0, ok ? 'approved' : 'rejected', ctx.params.id).run();
    await ctx.env.DB.prepare("UPDATE reports SET status = 'actioned' WHERE target_type = 'verify' AND target_id = ? AND status = 'open'").bind(ctx.params.id).run();
    if (ok) await award(ctx.env, ctx.params.id, 'verified');
    await notify(ctx.env, ctx.params.id, ok ? 'verified' : 'verify_rejected', {});
    return { ok: true };
  });

  r.get('/api/admin/hosts', async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.env.DB.prepare("SELECT user_id, name, city, verified, glitter FROM profiles WHERE host_status = 'pending' ORDER BY updated_at").all();
    return { pending: rows.results };
  });
  r.post('/api/admin/hosts/:id', async (ctx) => {
    await requireAdmin(ctx);
    const b = await readJson(ctx.req);
    const ok = b.approve !== false;
    await ctx.env.DB.prepare('UPDATE profiles SET host_status = ? WHERE user_id = ?').bind(ok ? 'approved' : null, ctx.params.id).run();
    await notify(ctx.env, ctx.params.id, ok ? 'host_approved' : 'host_rejected', {});
    return { ok: true };
  });

  // Add / edit counsellors (only real, checked professionals).
  r.post('/api/admin/counsellors', async (ctx) => {
    await requireAdmin(ctx);
    const b = await readJson(ctx.req);
    const cid = b.id ? v.str(b.id, 'id', { max: 64 }) : id('co_');
    const row = {
      id: cid,
      name: v.str(b.name, 'name', { required: true, max: 80 }),
      role: v.str(b.role, 'role', { required: true, max: 80 }),
      kind: v.oneOf(b.kind, 'kind', v.OPTIONS.counsel_kinds, { required: true }),
      years: v.int(b.years, 'years', 0, 60),
      languages: v.str(b.languages, 'languages', { max: 120 }),
      price: v.int(b.price, 'price (paise)', 0, 10000000, { required: true }),
      rating: v.num(b.rating, 'rating', 0, 5),
      bio: v.str(b.bio, 'bio', { max: 1000 }),
      slots: JSON.stringify(v.tags(b.slots, 'slots', { max: 50, len: 60 })),
      active: b.active === false ? 0 : 1,
      created_at: now(),
    };
    const k = Object.keys(row);
    await ctx.env.DB.prepare(
      `INSERT INTO counsellors (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})
       ON CONFLICT(id) DO UPDATE SET ${k.filter((x) => x !== 'id' && x !== 'created_at').map((x) => `${x} = excluded.${x}`).join(', ')}`
    ).bind(...k.map((x) => row[x])).run();
    return json({ id: cid }, 201);
  });

  r.del('/api/admin/posts/:id', async (ctx) => {
    await requireAdmin(ctx);
    await ctx.env.DB.prepare('UPDATE posts SET deleted = 1 WHERE id = ?').bind(ctx.params.id).run();
    return { ok: true };
  });

  r.get('/api/admin/payments', async (ctx) => {
    await requireAdmin(ctx);
    const limit = qint(ctx.url, 'limit', 50, 1, 200);
    const rows = await ctx.env.DB.prepare('SELECT * FROM payments ORDER BY created_at DESC LIMIT ?').bind(limit).all();
    return { payments: rows.results };
  });
}
