// Uploads go to R2. Files are served back through the Worker so privacy rules
// (closeted photos, selfies, chat files) are checked on every request.
import { json, bad, forbidden, notFound, unauthorized } from '../lib/http.js';
import { requireUser, rateLimit } from '../lib/auth.js';
import { id, now } from '../lib/crypto.js';
import { blockedBetween, isMatched } from '../lib/core.js';

const IMG = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const VID = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
const RULES = {
  photo: { types: IMG, max: 10 },
  selfie: { types: IMG, max: 10 },
  plan: { types: IMG, max: 10 },
  chat: { types: IMG, max: 10 },
  post: { types: { ...IMG, ...VID }, max: 100 },
  reel: { types: VID, max: 100 },
};

export function mediaRoutes(r) {
  // Upload: POST /api/media?purpose=photo with the raw file as the body
  // (or multipart form-data with a "file" field).
  r.post('/api/media', async (ctx) => {
    const u = await requireUser(ctx);
    await rateLimit(ctx.env, 'upload:' + u.id, 60, 3600e3);
    const purpose = ctx.url.searchParams.get('purpose');
    const rule = RULES[purpose];
    if (!rule) throw bad('purpose must be one of: ' + Object.keys(RULES).join(', '));

    let body, type, size;
    const ct = (ctx.req.headers.get('content-type') || '').split(';')[0].trim();
    if (ct === 'multipart/form-data') {
      const form = await ctx.req.formData();
      const f = form.get('file');
      if (!f || typeof f === 'string') throw bad('Add the file in a "file" field');
      body = f.stream(); type = f.type; size = f.size;
    } else {
      type = ct;
      size = +(ctx.req.headers.get('content-length') || 0);
      body = ctx.req.body;
    }
    const ext = rule.types[type];
    if (!ext) throw bad('This file type is not allowed here: ' + (type || 'unknown'));
    if (!size) throw bad('Send the file size (Content-Length)');
    if (size > rule.max * 1024 * 1024) throw bad(`File is too big (max ${rule.max} MB)`);

    const key = `${purpose}/${u.id}/${id()}.${ext}`;
    await ctx.env.MEDIA.put(key, body, { httpMetadata: { contentType: type } });
    await ctx.env.DB.prepare('INSERT INTO media (key, owner_id, purpose, mime, size, created_at) VALUES (?,?,?,?,?,?)')
      .bind(key, u.id, purpose, type, size, now()).run();
    return json({ key, url: '/media/' + key, type: type.startsWith('video') ? 'video' : 'image' }, 201);
  });
}

// GET /media/<key>
export async function serveMedia(ctx) {
  const key = decodeURIComponent(ctx.url.pathname.slice('/media/'.length));
  if (!key || key.includes('..')) throw notFound();
  const m = await ctx.env.DB.prepare('SELECT owner_id, purpose, mime FROM media WHERE key = ?').bind(key).first();
  if (!m) throw notFound();
  const viewer = ctx.user;

  if (m.purpose !== 'plan') {
    if (!viewer) throw unauthorized();
    const own = viewer.id === m.owner_id || viewer.role === 'admin';
    if (!own) {
      if (m.purpose === 'selfie') throw forbidden();
      if (await blockedBetween(ctx.env, viewer.id, m.owner_id)) throw notFound();
      if (m.purpose === 'photo') {
        const p = await ctx.env.DB.prepare('SELECT visibility FROM profiles WHERE user_id = ?').bind(m.owner_id).first();
        if (p && p.visibility === 'closeted' && !(await isMatched(ctx.env, viewer.id, m.owner_id))) throw forbidden('Photos unlock when you match');
      }
      if (m.purpose === 'chat') {
        const ok = await ctx.env.DB.prepare(
          'SELECT 1 FROM messages msg JOIN conversation_members cm ON cm.conv_id = msg.conv_id WHERE msg.media_key = ? AND cm.user_id = ? LIMIT 1'
        ).bind(key, viewer.id).first();
        if (!ok) throw forbidden();
      }
    }
  }

  // Range requests let videos seek and stream.
  const range = ctx.req.headers.get('range');
  let obj;
  if (range) {
    const mm = range.match(/bytes=(\d*)-(\d*)/);
    if (mm) {
      const head = await ctx.env.MEDIA.head(key);
      if (!head) throw notFound();
      const total = head.size;
      let start = mm[1] ? +mm[1] : total - +mm[2];
      let end = mm[2] && mm[1] ? +mm[2] : total - 1;
      start = Math.max(0, start); end = Math.min(total - 1, end);
      obj = await ctx.env.MEDIA.get(key, { range: { offset: start, length: end - start + 1 } });
      if (!obj) throw notFound();
      return new Response(obj.body, {
        status: 206,
        headers: {
          'content-type': m.mime, 'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${total}`, 'accept-ranges': 'bytes',
          'cache-control': m.purpose === 'plan' ? 'public, max-age=86400' : 'private, max-age=3600',
        },
      });
    }
  }
  obj = await ctx.env.MEDIA.get(key);
  if (!obj) throw notFound();
  return new Response(obj.body, {
    headers: {
      'content-type': m.mime, 'content-length': String(obj.size), 'accept-ranges': 'bytes',
      'cache-control': m.purpose === 'plan' ? 'public, max-age=86400' : 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}
