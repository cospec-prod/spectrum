// Spaces, counselling, houses, notifications, blocking, reporting, hide-from-contacts.
import { json, readJson, bad, notFound, forbidden, conflict, qint } from '../lib/http.js';
import { requireUser, rateLimit } from '../lib/auth.js';
import { id, now, sha256 } from '../lib/crypto.js';
import * as v from '../lib/validate.js';
import { award, notify, myProfile, pair } from '../lib/core.js';
import { startPayment } from '../lib/payments.js';
import { pushLive } from './chat.js';

export function communityRoutes(r) {
  // ---------- spaces ----------
  r.get('/api/spaces', async (ctx) => {
    const u = await requireUser(ctx);
    const rows = await ctx.env.DB.prepare(
      `SELECT s.id, s.name, s.description, s.emoji, s.color, s.members, s.conv_id, s.created_at,
              EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = s.id AND m.user_id = ?) AS joined
         FROM spaces s ORDER BY joined DESC, s.members DESC, s.created_at LIMIT 200`
    ).bind(u.id).all();
    return { spaces: rows.results.map((s) => ({ ...s, joined: !!s.joined, conv_id: s.joined ? s.conv_id : null })) };
  });

  r.post('/api/spaces', async (ctx) => {
    const u = await requireUser(ctx);
    await rateLimit(ctx.env, 'space:' + u.id, 3, 86400e3);
    const b = await readJson(ctx.req);
    const name = v.str(b.name, 'name', { min: 3, max: 40, required: true });
    const description = v.str(b.description, 'description', { max: 300 });
    const emoji = v.str(b.emoji, 'emoji', { max: 8 }) || '💬';
    const color = v.str(b.color, 'color', { max: 9 }) || '#b69cff';
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw bad('Colour must look like #ff4fa3');
    if (await ctx.env.DB.prepare('SELECT 1 FROM spaces WHERE name = ? COLLATE NOCASE').bind(name).first()) throw conflict('A space with that name exists');
    const sid = id('sp_'), cid = id('c_'), t = now();
    await ctx.env.DB.batch([
      ctx.env.DB.prepare("INSERT INTO conversations (id, kind, space_id, created_at) VALUES (?,'space',?,?)").bind(cid, sid, t),
      ctx.env.DB.prepare('INSERT INTO spaces (id, name, description, emoji, color, created_by, conv_id, members, created_at) VALUES (?,?,?,?,?,?,?,1,?)').bind(sid, name, description, emoji, color, u.id, cid, t),
      ctx.env.DB.prepare("INSERT INTO space_members (space_id, user_id, role, joined_at) VALUES (?,?,'owner',?)").bind(sid, u.id, t),
      ctx.env.DB.prepare('INSERT INTO conversation_members (conv_id, user_id, last_read) VALUES (?,?,?)').bind(cid, u.id, t),
    ]);
    await award(ctx.env, u.id, 'space_created', sid);
    return json({ id: sid, conv_id: cid }, 201);
  });

  r.post('/api/spaces/:id/join', async (ctx) => {
    const u = await requireUser(ctx);
    const s = await ctx.env.DB.prepare('SELECT id, conv_id FROM spaces WHERE id = ?').bind(ctx.params.id).first();
    if (!s) throw notFound('Space not found');
    const res = await ctx.env.DB.prepare('INSERT OR IGNORE INTO space_members (space_id, user_id, joined_at) VALUES (?,?,?)').bind(s.id, u.id, now()).run();
    if (res.meta.changes) {
      await ctx.env.DB.batch([
        ctx.env.DB.prepare('INSERT OR IGNORE INTO conversation_members (conv_id, user_id, last_read) VALUES (?,?,0)').bind(s.conv_id, u.id),
        ctx.env.DB.prepare('UPDATE spaces SET members = members + 1 WHERE id = ?').bind(s.id),
      ]);
    }
    return { joined: true, conv_id: s.conv_id };
  });

  r.post('/api/spaces/:id/leave', async (ctx) => {
    const u = await requireUser(ctx);
    const s = await ctx.env.DB.prepare('SELECT id, conv_id FROM spaces WHERE id = ?').bind(ctx.params.id).first();
    if (!s) throw notFound('Space not found');
    const res = await ctx.env.DB.prepare('DELETE FROM space_members WHERE space_id = ? AND user_id = ?').bind(s.id, u.id).run();
    if (res.meta.changes) {
      await ctx.env.DB.batch([
        ctx.env.DB.prepare('DELETE FROM conversation_members WHERE conv_id = ? AND user_id = ?').bind(s.conv_id, u.id),
        ctx.env.DB.prepare('UPDATE spaces SET members = MAX(0, members - 1) WHERE id = ?').bind(s.id),
      ]);
      ctx.waitUntil(ctx.env.CHAT.get(ctx.env.CHAT.idFromName(s.conv_id)).fetch('https://chat/kick', { method: 'POST', body: JSON.stringify({ user_id: u.id }) }).catch(() => {}));
    }
    return { joined: false };
  });

  // ---------- houses ----------
  r.get('/api/houses', async (ctx) => {
    await requireUser(ctx);
    const rows = await ctx.env.DB.prepare(
      "SELECT house, COUNT(*) AS members, COALESCE(SUM(glitter),0) AS glitter FROM profiles p JOIN users u ON u.id = p.user_id WHERE house IS NOT NULL AND u.status = 'active' GROUP BY house"
    ).all();
    const by = Object.fromEntries(rows.results.map((x) => [x.house, x]));
    return {
      houses: v.OPTIONS.house.map(([k, name]) => ({ key: k, name, members: by[k] ? by[k].members : 0, glitter: by[k] ? by[k].glitter : 0 }))
        .sort((a, b) => b.glitter - a.glitter),
    };
  });

  // ---------- counselling ----------
  r.get('/api/counsellors', async (ctx) => {
    await requireUser(ctx);
    const kind = ctx.url.searchParams.get('kind');
    const rows = kind
      ? await ctx.env.DB.prepare('SELECT * FROM counsellors WHERE active = 1 AND kind = ? ORDER BY rating DESC').bind(v.oneOf(kind, 'kind', v.OPTIONS.counsel_kinds)).all()
      : await ctx.env.DB.prepare('SELECT * FROM counsellors WHERE active = 1 ORDER BY rating DESC').all();
    return {
      counsellors: rows.results.map((c) => ({ ...c, slots: v.J(c.slots, []), price_rupees: c.price / 100 })),
      crisis_line: { name: 'Tele-MANAS', number: '14416', note: 'Free, 24/7, Government of India mental health helpline' },
    };
  });

  r.post('/api/counsellors/:id/book', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const c = await ctx.env.DB.prepare('SELECT * FROM counsellors WHERE id = ? AND active = 1').bind(ctx.params.id).first();
    if (!c) throw notFound('Counsellor not found');
    const slot = v.str(b.slot, 'slot', { required: true, max: 60 });
    if (!v.J(c.slots, []).includes(slot)) throw bad('That slot is no longer available');
    const taken = await ctx.env.DB.prepare("SELECT 1 FROM counsel_bookings WHERE counsellor_id = ? AND slot = ? AND (status = 'confirmed' OR (status = 'pending' AND created_at > ?))").bind(c.id, slot, now() - 20 * 60e3).first();
    if (taken) throw conflict('Someone just booked that slot. Pick another.');
    const bid = id('cb_');
    await ctx.env.DB.prepare("INSERT INTO counsel_bookings (id, counsellor_id, user_id, slot, use_alias, note, amount, status, created_at) VALUES (?,?,?,?,?,?,?,'pending',?)")
      .bind(bid, c.id, u.id, slot, b.use_alias === false ? 0 : 1, v.str(b.note, 'note', { max: 500 }), c.price, now()).run();
    const pay = await startPayment(ctx.env, u.id, 'counsel', bid, c.price);
    await ctx.env.DB.prepare('UPDATE counsel_bookings SET payment_id = ? WHERE id = ?').bind(pay.payment_id, bid).run();
    return json({ booking_id: bid, status: 'pending', ...pay }, 201);
  });

  r.get('/api/me/counselling', async (ctx) => {
    const u = await requireUser(ctx);
    const rows = await ctx.env.DB.prepare(
      "SELECT cb.id, cb.slot, cb.status, cb.amount, cb.created_at, c.name, c.role, c.kind FROM counsel_bookings cb JOIN counsellors c ON c.id = cb.counsellor_id WHERE cb.user_id = ? AND cb.status != 'cancelled' ORDER BY cb.created_at DESC"
    ).bind(u.id).all();
    return { sessions: rows.results };
  });

  // ---------- notifications ----------
  r.get('/api/notifications', async (ctx) => {
    const u = await requireUser(ctx);
    const before = qint(ctx.url, 'before', 9e15, 0, 9e15);
    const rows = await ctx.env.DB.prepare('SELECT id, type, data, read, created_at FROM notifications WHERE user_id = ? AND created_at < ? ORDER BY created_at DESC LIMIT 50').bind(u.id, before).all();
    const unread = await ctx.env.DB.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read = 0').bind(u.id).first();
    const msgs = await ctx.env.DB.prepare(
      'SELECT COUNT(*) n FROM messages m JOIN conversation_members cm ON cm.conv_id = m.conv_id AND cm.user_id = ? WHERE m.created_at > cm.last_read AND m.sender_id != ? AND cm.muted = 0'
    ).bind(u.id, u.id).first();
    const likes = await ctx.env.DB.prepare(
      "SELECT COUNT(*) n FROM likes l WHERE l.to_id = ? AND l.mode IN ('dating','casual') AND NOT EXISTS (SELECT 1 FROM likes x WHERE x.from_id = ? AND x.to_id = l.from_id AND x.mode = l.mode) AND NOT EXISTS (SELECT 1 FROM passes x WHERE x.from_id = ? AND x.to_id = l.from_id AND x.mode = l.mode)"
    ).bind(u.id, u.id, u.id).first();
    return {
      notifications: rows.results.map((n) => ({ ...n, read: !!n.read, data: v.J(n.data, {}) })),
      unread: unread.n, unread_messages: msgs.n, likes_waiting: likes.n,
    };
  });
  r.post('/api/notifications/read', async (ctx) => {
    const u = await requireUser(ctx);
    await ctx.env.DB.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0').bind(u.id).run();
    return { ok: true };
  });

  // ---------- blocking ----------
  r.post('/api/blocks/:userId', async (ctx) => {
    const u = await requireUser(ctx);
    const other = ctx.params.userId;
    if (other === u.id) throw bad("You can't block yourself");
    const [a, b] = pair(u.id, other);
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)').bind(u.id, other, now()),
      ctx.env.DB.prepare("UPDATE matches SET status = 'ended' WHERE user_a = ? AND user_b = ?").bind(a, b),
      ctx.env.DB.prepare('DELETE FROM follows WHERE (follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?)').bind(u.id, other, other, u.id),
      ctx.env.DB.prepare('DELETE FROM likes WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').bind(u.id, other, other, u.id),
      ctx.env.DB.prepare(
        "DELETE FROM conversation_members WHERE conv_id IN (SELECT c.id FROM conversations c JOIN conversation_members x ON x.conv_id = c.id AND x.user_id = ? JOIN conversation_members y ON y.conv_id = c.id AND y.user_id = ? WHERE c.kind = 'dm')"
      ).bind(u.id, other),
    ]);
    return { blocked: true };
  });
  r.del('/api/blocks/:userId', async (ctx) => {
    const u = await requireUser(ctx);
    await ctx.env.DB.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').bind(u.id, ctx.params.userId).run();
    return { blocked: false };
  });
  r.get('/api/blocks', async (ctx) => {
    const u = await requireUser(ctx);
    const rows = await ctx.env.DB.prepare(
      "SELECT b.blocked_id AS id, CASE WHEN p.visibility = 'closeted' THEN COALESCE(p.alias,'Someone') ELSE p.name END AS name, b.created_at FROM blocks b JOIN profiles p ON p.user_id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC"
    ).bind(u.id).all();
    return { blocked: rows.results };
  });

  // ---------- reports ----------
  r.post('/api/reports', async (ctx) => {
    const u = await requireUser(ctx);
    await rateLimit(ctx.env, 'report:' + u.id, 20, 86400e3);
    const b = await readJson(ctx.req);
    const type = v.oneOf(b.target_type, 'target_type', ['user', 'post', 'comment', 'message', 'plan', 'space'], { required: true });
    const target = v.str(b.target_id, 'target_id', { required: true, max: 64 });
    const reason = v.oneOf(b.reason, 'reason', v.OPTIONS.report_reasons, { required: true });
    const details = v.str(b.details, 'details', { max: 1000 });
    await ctx.env.DB.prepare('INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details, created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(id('rp_'), u.id, type, target, reason, details, now()).run();
    // Reporting a person also blocks them, unless the reporter asks not to.
    if (type === 'user' && b.also_block !== false && target !== u.id) {
      await ctx.env.DB.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)').bind(u.id, target, now()).run();
    }
    return json({ ok: true, message: 'Thanks. Our safety team will review this.' }, 201);
  });

  // ---------- hide from contacts ----------
  // The app hashes each contact's number (SHA-256 of +91XXXXXXXXXX) on the phone and sends only hashes.
  r.put('/api/me/contacts', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    let hashes = b.hashes;
    if (!Array.isArray(hashes) && Array.isArray(b.phones)) {
      // convenience for the web app: plain numbers are hashed here and never stored
      hashes = [];
      for (const p of b.phones.slice(0, 5000)) { try { hashes.push(await sha256(v.phone(p))); } catch { /* skip bad numbers */ } }
    }
    if (!Array.isArray(hashes)) throw bad('Send hashes (or phones)');
    hashes = [...new Set(hashes.filter((h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h)))].slice(0, 5000);
    const stmts = [ctx.env.DB.prepare('DELETE FROM contact_hashes WHERE user_id = ?').bind(u.id)];
    for (const h of hashes) stmts.push(ctx.env.DB.prepare('INSERT OR IGNORE INTO contact_hashes (user_id, phone_hash) VALUES (?,?)').bind(u.id, h));
    for (let i = 0; i < stmts.length; i += 100) await ctx.env.DB.batch(stmts.slice(i, i + 100));
    await ctx.env.DB.prepare('UPDATE profiles SET hide_contacts = 1 WHERE user_id = ?').bind(u.id).run();
    return { ok: true, saved: hashes.length, hide_contacts: true };
  });
  r.del('/api/me/contacts', async (ctx) => {
    const u = await requireUser(ctx);
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('DELETE FROM contact_hashes WHERE user_id = ?').bind(u.id),
      ctx.env.DB.prepare('UPDATE profiles SET hide_contacts = 0 WHERE user_id = ?').bind(u.id),
    ]);
    return { ok: true, hide_contacts: false };
  });
}
