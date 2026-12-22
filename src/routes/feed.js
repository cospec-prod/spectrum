// Home feed posts and Reel videos, with likes and comments.
import { json, readJson, bad, notFound, forbidden, qint } from '../lib/http.js';
import { requireUser, rateLimit } from '../lib/auth.js';
import { id, now } from '../lib/crypto.js';
import * as v from '../lib/validate.js';
import { award, notify, blockedBetween, mediaUrl, levelFor } from '../lib/core.js';

const NOT_BLOCKED = `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = x.user_id) OR (b.blocker_id = x.user_id AND b.blocked_id = ?))`;

// Author shown on a post. Closeted people post under their alias with no photo.
const AUTHOR_COLS = `p.name AS a_name, p.alias AS a_alias, p.visibility AS a_vis, p.username AS a_username, p.verified AS a_verified, p.house AS a_house, p.glitter AS a_glitter,
  (SELECT media_key FROM photos ph WHERE ph.user_id = x.user_id ORDER BY pos LIMIT 1) AS a_photo`;
function author(row) {
  const closeted = row.a_vis === 'closeted';
  return {
    id: row.user_id,
    name: closeted ? row.a_alias || 'Someone' : row.a_name,
    username: closeted ? null : row.a_username,
    avatar: closeted ? null : mediaUrl(row.a_photo),
    verified: !!row.a_verified, house: row.a_house, level: levelFor(row.a_glitter || 0).name,
  };
}
const shapePost = (x) => ({
  id: x.id, kind: x.kind, body: x.body, media_url: mediaUrl(x.media_key), media_type: x.media_type,
  likes: x.likes, comments: x.comments, liked: !!x.liked, created_at: x.created_at, author: author(x),
});

async function listPosts(ctx, where, args, limitDefault = 20) {
  const u = await requireUser(ctx);
  const before = qint(ctx.url, 'before', 9e15, 0, 9e15);
  const limit = qint(ctx.url, 'limit', limitDefault, 1, 50);
  const rows = await ctx.env.DB.prepare(
    `SELECT x.*, ${AUTHOR_COLS}, EXISTS (SELECT 1 FROM post_likes pl WHERE pl.post_id = x.id AND pl.user_id = ?) AS liked
       FROM posts x JOIN profiles p ON p.user_id = x.user_id JOIN users us ON us.id = x.user_id
      WHERE x.deleted = 0 AND us.status = 'active' AND x.created_at < ? AND ${NOT_BLOCKED} AND ${where}
      ORDER BY x.created_at DESC LIMIT ?`
  ).bind(u.id, before, u.id, u.id, ...args, limit).all();
  const posts = rows.results.map(shapePost);
  return { posts, next_before: posts.length === limit ? posts[posts.length - 1].created_at : null };
}

export function feedRoutes(r) {
  r.post('/api/posts', async (ctx) => {
    const u = await requireUser(ctx);
    await rateLimit(ctx.env, 'post:' + u.id, 30, 3600e3);
    const b = await readJson(ctx.req);
    const kind = v.oneOf(b.kind || 'post', 'kind', ['post', 'reel'], { required: true });
    const body = v.str(b.body, 'caption', { max: 2200 });
    let mediaKey = null, mediaType = null;
    if (b.media_key) {
      mediaKey = v.str(b.media_key, 'media_key', { max: 200 });
      const m = await ctx.env.DB.prepare('SELECT owner_id, purpose, mime FROM media WHERE key = ?').bind(mediaKey).first();
      if (!m || m.owner_id !== u.id || m.purpose !== kind) throw bad(`Upload the file first with purpose "${kind}"`);
      mediaType = m.mime.startsWith('video') ? 'video' : 'image';
    }
    if (kind === 'reel' && mediaType !== 'video') throw bad('A reel needs a video');
    if (!body && !mediaKey) throw bad('Write something or add a photo');
    const p = await ctx.env.DB.prepare('SELECT house FROM profiles WHERE user_id = ?').bind(u.id).first();
    const pid = id('po_');
    await ctx.env.DB.prepare('INSERT INTO posts (id, user_id, kind, body, media_key, media_type, house, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(pid, u.id, kind, body, mediaKey, mediaType, p.house, now()).run();
    await award(ctx.env, u.id, kind, new Date().toISOString().slice(0, 10)); // once a day
    return json({ id: pid }, 201);
  });

  // Home feed. scope = all (default) | following | house
  r.get('/api/feed', async (ctx) => {
    const u = await requireUser(ctx);
    const scope = ctx.url.searchParams.get('scope') || 'all';
    if (scope === 'following')
      return listPosts(ctx, "x.kind = 'post' AND (x.user_id = ? OR x.user_id IN (SELECT followee_id FROM follows WHERE follower_id = ?))", [u.id, u.id]);
    if (scope === 'house') {
      const p = await ctx.env.DB.prepare('SELECT house FROM profiles WHERE user_id = ?').bind(u.id).first();
      if (!p.house) return { posts: [], next_before: null, message: 'Pick a house to see its feed' };
      return listPosts(ctx, "x.kind = 'post' AND x.house = ?", [p.house]);
    }
    return listPosts(ctx, "x.kind = 'post'", []);
  });

  r.get('/api/reels', (ctx) => listPosts(ctx, "x.kind = 'reel'", [], 10));
  r.get('/api/users/:id/posts', (ctx) => {
    const kind = ctx.url.searchParams.get('kind') === 'reel' ? 'reel' : 'post';
    return listPosts(ctx, 'x.user_id = ? AND x.kind = ?', [ctx.params.id, kind]);
  });

  r.get('/api/posts/:id', async (ctx) => {
    const res = await listPosts(ctx, 'x.id = ?', [ctx.params.id], 1);
    if (!res.posts.length) throw notFound('Post not found');
    return res.posts[0];
  });

  r.del('/api/posts/:id', async (ctx) => {
    const u = await requireUser(ctx);
    const p = await ctx.env.DB.prepare('SELECT user_id FROM posts WHERE id = ? AND deleted = 0').bind(ctx.params.id).first();
    if (!p) throw notFound();
    if (p.user_id !== u.id && u.role !== 'admin') throw forbidden();
    await ctx.env.DB.prepare('UPDATE posts SET deleted = 1 WHERE id = ?').bind(ctx.params.id).run();
    return { ok: true };
  });

  r.post('/api/posts/:id/like', async (ctx) => {
    const u = await requireUser(ctx);
    const p = await ctx.env.DB.prepare('SELECT user_id FROM posts WHERE id = ? AND deleted = 0').bind(ctx.params.id).first();
    if (!p || (await blockedBetween(ctx.env, u.id, p.user_id))) throw notFound();
    const res = await ctx.env.DB.prepare('INSERT OR IGNORE INTO post_likes (post_id, user_id, created_at) VALUES (?,?,?)').bind(ctx.params.id, u.id, now()).run();
    if (res.meta.changes) {
      await ctx.env.DB.prepare('UPDATE posts SET likes = likes + 1 WHERE id = ?').bind(ctx.params.id).run();
      if (p.user_id !== u.id) await notify(ctx.env, p.user_id, 'post_like', { post_id: ctx.params.id, user_id: u.id });
    }
    const n = await ctx.env.DB.prepare('SELECT likes FROM posts WHERE id = ?').bind(ctx.params.id).first();
    return { liked: true, likes: n.likes };
  });
  r.del('/api/posts/:id/like', async (ctx) => {
    const u = await requireUser(ctx);
    const res = await ctx.env.DB.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').bind(ctx.params.id, u.id).run();
    if (res.meta.changes) await ctx.env.DB.prepare('UPDATE posts SET likes = MAX(0, likes - 1) WHERE id = ?').bind(ctx.params.id).run();
    const n = await ctx.env.DB.prepare('SELECT likes FROM posts WHERE id = ?').bind(ctx.params.id).first();
    return { liked: false, likes: n ? n.likes : 0 };
  });

  r.get('/api/posts/:id/comments', async (ctx) => {
    const u = await requireUser(ctx);
    const rows = await ctx.env.DB.prepare(
      `SELECT x.*, ${AUTHOR_COLS} FROM comments x JOIN profiles p ON p.user_id = x.user_id JOIN users us ON us.id = x.user_id
        WHERE x.post_id = ? AND x.deleted = 0 AND us.status = 'active' AND ${NOT_BLOCKED}
        ORDER BY x.created_at ASC LIMIT 200`
    ).bind(ctx.params.id, u.id, u.id).all();
    return { comments: rows.results.map((c) => ({ id: c.id, body: c.body, created_at: c.created_at, author: author(c) })) };
  });

  r.post('/api/posts/:id/comments', async (ctx) => {
    const u = await requireUser(ctx);
    await rateLimit(ctx.env, 'comment:' + u.id, 60, 3600e3);
    const b = await readJson(ctx.req);
    const body = v.str(b.body, 'comment', { min: 1, max: 500, required: true });
    const p = await ctx.env.DB.prepare('SELECT user_id FROM posts WHERE id = ? AND deleted = 0').bind(ctx.params.id).first();
    if (!p || (await blockedBetween(ctx.env, u.id, p.user_id))) throw notFound();
    const cid = id('cm_');
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('INSERT INTO comments (id, post_id, user_id, body, created_at) VALUES (?,?,?,?,?)').bind(cid, ctx.params.id, u.id, body, now()),
      ctx.env.DB.prepare('UPDATE posts SET comments = comments + 1 WHERE id = ?').bind(ctx.params.id),
    ]);
    if (p.user_id !== u.id) await notify(ctx.env, p.user_id, 'comment', { post_id: ctx.params.id, comment_id: cid, user_id: u.id });
    return json({ id: cid }, 201);
  });

  r.del('/api/comments/:id', async (ctx) => {
    const u = await requireUser(ctx);
    const c = await ctx.env.DB.prepare('SELECT c.user_id, c.post_id, p.user_id AS post_owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ? AND c.deleted = 0').bind(ctx.params.id).first();
    if (!c) throw notFound();
    if (![c.user_id, c.post_owner].includes(u.id) && u.role !== 'admin') throw forbidden();
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('UPDATE comments SET deleted = 1 WHERE id = ?').bind(ctx.params.id),
      ctx.env.DB.prepare('UPDATE posts SET comments = MAX(0, comments - 1) WHERE id = ?').bind(c.post_id),
    ]);
    return { ok: true };
  });
}
