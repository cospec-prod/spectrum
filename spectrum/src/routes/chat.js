// Conversations: one-to-one chats (after a match) and space group chats.
// REST for history and sending; a WebSocket per open chat for live updates.
import { json, readJson, bad, notFound, forbidden, qint } from '../lib/http.js';
import { requireUser, rateLimit } from '../lib/auth.js';
import { id, now } from '../lib/crypto.js';
import * as v from '../lib/validate.js';
import { publicProfile, photosOf, myProfile, blockedBetween, award, mediaUrl } from '../lib/core.js';

export async function membership(env, convId, userId) {
  return env.DB.prepare(
    'SELECT c.id, c.kind, c.space_id, cm.last_read FROM conversations c JOIN conversation_members cm ON cm.conv_id = c.id AND cm.user_id = ? WHERE c.id = ?'
  ).bind(userId, convId).first();
}

const room = (env, convId) => env.CHAT.get(env.CHAT.idFromName(convId));

export async function pushLive(env, convId, event) {
  try {
    await room(env, convId).fetch('https://chat/broadcast', { method: 'POST', body: JSON.stringify(event) });
  } catch { /* live push is best effort; messages are already saved */ }
}

async function otherMember(env, convId, me) {
  const r = await env.DB.prepare('SELECT user_id FROM conversation_members WHERE conv_id = ? AND user_id != ? LIMIT 1').bind(convId, me).first();
  return r && r.user_id;
}

function shapeMessage(m) {
  return { id: m.id, conv_id: m.conv_id, sender_id: m.sender_id, body: m.deleted ? null : m.body, media_url: m.deleted ? null : mediaUrl(m.media_key), deleted: !!m.deleted, created_at: m.created_at };
}

export function chatRoutes(r) {
  r.get('/api/conversations', async (ctx) => {
    const u = await requireUser(ctx);
    const me = await myProfile(ctx.env, u.id);
    const rows = await ctx.env.DB.prepare(
      `SELECT c.id, c.kind, c.space_id, c.last_at, cm.last_read, cm.muted,
              (SELECT COUNT(*) FROM messages m WHERE m.conv_id = c.id AND m.created_at > cm.last_read AND m.sender_id != ?) AS unread,
              (SELECT json_object('body', m.body, 'sender_id', m.sender_id, 'created_at', m.created_at, 'has_media', m.media_key IS NOT NULL, 'deleted', m.deleted)
                 FROM messages m WHERE m.conv_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last,
              (SELECT user_id FROM conversation_members o WHERE o.conv_id = c.id AND o.user_id != ? LIMIT 1) AS other_id,
              s.name AS space_name, s.emoji AS space_emoji, s.color AS space_color
         FROM conversations c JOIN conversation_members cm ON cm.conv_id = c.id AND cm.user_id = ?
         LEFT JOIN spaces s ON s.id = c.space_id
        ORDER BY COALESCE(c.last_at, c.created_at) DESC LIMIT 200`
    ).bind(u.id, u.id, u.id).all();
    const dmIds = rows.results.filter((x) => x.kind === 'dm' && x.other_id).map((x) => x.other_id);
    const profs = dmIds.length
      ? (await ctx.env.DB.prepare(`SELECT * FROM profiles WHERE user_id IN (${dmIds.map(() => '?').join(',')})`).bind(...dmIds).all()).results
      : [];
    const byId = Object.fromEntries(profs.map((p) => [p.user_id, p]));
    const ph = await photosOf(ctx.env, dmIds);
    return {
      conversations: rows.results.filter((x) => x.kind !== 'dm' || byId[x.other_id]).map((x) => ({
        id: x.id, kind: x.kind, unread: x.unread, muted: !!x.muted, last_at: x.last_at,
        last: x.last ? (() => { const l = JSON.parse(x.last); return { ...l, body: l.deleted ? null : l.body }; })() : null,
        with: x.kind === 'dm' ? publicProfile(byId[x.other_id], ph[x.other_id] || [], me, { matched: true }) : null,
        space: x.kind === 'space' ? { id: x.space_id, name: x.space_name, emoji: x.space_emoji, color: x.space_color } : null,
      })),
    };
  });

  r.get('/api/conversations/:id/messages', async (ctx) => {
    const u = await requireUser(ctx);
    const c = await membership(ctx.env, ctx.params.id, u.id);
    if (!c) throw notFound('Chat not found');
    const before = qint(ctx.url, 'before', 9e15, 0, 9e15);
    const limit = qint(ctx.url, 'limit', 40, 1, 100);
    const rows = await ctx.env.DB.prepare(
      `SELECT m.* FROM messages m WHERE m.conv_id = ? AND m.created_at < ?
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ? AND b.blocked_id = m.sender_id)
       ORDER BY m.created_at DESC LIMIT ?`
    ).bind(c.id, before, u.id, limit).all();
    let others = [];
    if (c.kind === 'dm') {
      const o = await otherMember(ctx.env, c.id, u.id);
      const lr = o && (await ctx.env.DB.prepare('SELECT last_read FROM conversation_members WHERE conv_id = ? AND user_id = ?').bind(c.id, o).first());
      others = lr ? [{ user_id: o, last_read: lr.last_read }] : [];
    }
    return { messages: rows.results.reverse().map(shapeMessage), read_by: others, has_more: rows.results.length === limit };
  });

  r.post('/api/conversations/:id/messages', async (ctx) => {
    const u = await requireUser(ctx);
    await rateLimit(ctx.env, 'msg:' + u.id, 60, 60e3);
    const c = await membership(ctx.env, ctx.params.id, u.id);
    if (!c) throw notFound('Chat not found');
    const b = await readJson(ctx.req);
    const body = v.str(b.body, 'message', { max: 2000 });
    let mediaKey = null;
    if (b.media_key) {
      mediaKey = v.str(b.media_key, 'media_key', { max: 200 });
      const m = await ctx.env.DB.prepare('SELECT owner_id, purpose FROM media WHERE key = ?').bind(mediaKey).first();
      if (!m || m.owner_id !== u.id || m.purpose !== 'chat') throw bad('Upload the image first with purpose "chat"');
    }
    if (!body && !mediaKey) throw bad('Write something first');
    if (c.kind === 'dm') {
      const o = await otherMember(ctx.env, c.id, u.id);
      if (!o) throw forbidden('This chat has ended');
      if (await blockedBetween(ctx.env, u.id, o)) throw forbidden("You can't message this person");
    }
    const t = now();
    const mid = id('msg_');
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('INSERT INTO messages (id, conv_id, sender_id, body, media_key, created_at) VALUES (?,?,?,?,?,?)').bind(mid, c.id, u.id, body, mediaKey, t),
      ctx.env.DB.prepare('UPDATE conversations SET last_at = ? WHERE id = ?').bind(t, c.id),
      ctx.env.DB.prepare('UPDATE conversation_members SET last_read = ? WHERE conv_id = ? AND user_id = ?').bind(t, c.id, u.id),
    ]);
    if (c.kind === 'dm') await award(ctx.env, u.id, 'first_message', c.id);
    const msg = shapeMessage({ id: mid, conv_id: c.id, sender_id: u.id, body, media_key: mediaKey, created_at: t, deleted: 0 });
    ctx.waitUntil(pushLive(ctx.env, c.id, { type: 'message', message: msg }));
    return json(msg, 201);
  });

  r.post('/api/conversations/:id/read', async (ctx) => {
    const u = await requireUser(ctx);
    const c = await membership(ctx.env, ctx.params.id, u.id);
    if (!c) throw notFound('Chat not found');
    const t = now();
    await ctx.env.DB.prepare('UPDATE conversation_members SET last_read = ? WHERE conv_id = ? AND user_id = ?').bind(t, c.id, u.id).run();
    ctx.waitUntil(pushLive(ctx.env, c.id, { type: 'read', user_id: u.id, at: t }));
    return { ok: true };
  });

  r.post('/api/conversations/:id/mute', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const res = await ctx.env.DB.prepare('UPDATE conversation_members SET muted = ? WHERE conv_id = ? AND user_id = ?').bind(b.muted ? 1 : 0, ctx.params.id, u.id).run();
    if (!res.meta.changes) throw notFound('Chat not found');
    return { muted: !!b.muted };
  });

  // Unsend your own message.
  r.del('/api/messages/:id', async (ctx) => {
    const u = await requireUser(ctx);
    const m = await ctx.env.DB.prepare('SELECT conv_id, sender_id FROM messages WHERE id = ?').bind(ctx.params.id).first();
    if (!m || m.sender_id !== u.id) throw notFound();
    await ctx.env.DB.prepare('UPDATE messages SET deleted = 1, body = NULL WHERE id = ?').bind(ctx.params.id).run();
    ctx.waitUntil(pushLive(ctx.env, m.conv_id, { type: 'deleted', message_id: ctx.params.id }));
    return { ok: true };
  });

  // Live connection: wss://<host>/api/conversations/<id>/ws
  // Browsers send the session cookie automatically; the app can add ?token=<session token>.
  r.get('/api/conversations/:id/ws', async (ctx) => {
    const u = await requireUser(ctx);
    if (ctx.req.headers.get('upgrade') !== 'websocket') throw bad('This address is for WebSocket connections');
    const c = await membership(ctx.env, ctx.params.id, u.id);
    if (!c) throw notFound('Chat not found');
    const h = new Headers(ctx.req.headers);
    h.set('x-user-id', u.id);
    return room(ctx.env, c.id).fetch(new Request('https://chat/ws', { headers: h }));
  });
}
