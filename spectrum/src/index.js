// Spectrum backend: one Cloudflare Worker.
//   /api/*    the JSON API
//   /media/*  uploaded photos and videos (privacy-checked)
//   anything else: the landing page and web app files in ./public
import { Router, json, HttpError, corsHeaders } from './lib/http.js';
import { currentUser } from './lib/auth.js';
import { now } from './lib/crypto.js';
import { authRoutes } from './routes/auth.js';
import { profileRoutes } from './routes/profile.js';
import { mediaRoutes, serveMedia } from './routes/media.js';
import { connectRoutes } from './routes/connect.js';
import { chatRoutes } from './routes/chat.js';
import { feedRoutes } from './routes/feed.js';
import { realRoutes } from './routes/real.js';
import { communityRoutes } from './routes/community.js';
import { adminRoutes } from './routes/admin.js';
import { plusRoutes } from './routes/plus.js';
export { ChatRoom } from './chat-room.js';

const router = new Router();
router.get('/api/health', () => ({ ok: true, time: now() }));
authRoutes(router);
profileRoutes(router);
mediaRoutes(router);
connectRoutes(router);
chatRoutes(router);
feedRoutes(router);
realRoutes(router);
communityRoutes(router);
plusRoutes(router);
adminRoutes(router);

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
};

function withHeaders(res, extra) {
  if (res.status === 101) return res; // WebSocket upgrade: leave untouched
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY, ...extra })) r.headers.set(k, v);
  return r;
}

function errorResponse(e) {
  if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
  console.error('Unhandled error', e && e.stack ? e.stack : e);
  return json({ error: 'Something went wrong on our side. Please try again.' }, 500);
}

// Cookie-authenticated writes must come from our own site (or an allowed app origin).
function csrfOk(req, url, env) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  if ((req.headers.get('authorization') || '').startsWith('Bearer ')) return true;
  const origin = req.headers.get('origin');
  if (!origin) return true; // non-browser clients
  if (origin === url.origin) return true;
  return (env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).includes(origin);
}

export default {
  async fetch(req, env, execCtx) {
    const url = new URL(req.url);
    const path = url.pathname;
    const cors = corsHeaders(req, env);

    if (path.startsWith('/api/') || path.startsWith('/media/')) {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      try {
        if (!csrfOk(req, url, env)) throw new HttpError(403, 'Request blocked (cross-site)');
        const user = await currentUser(env, req);
        const ctx = { env, req, url, user, params: {}, waitUntil: (p) => execCtx.waitUntil(p) };
        if (path.startsWith('/media/')) return withHeaders(await serveMedia(ctx), cors);
        const hit = router.match(req.method, path);
        if (!hit) throw new HttpError(404, 'No such API route');
        if (hit.methodNotAllowed) throw new HttpError(405, 'Method not allowed');
        ctx.params = hit.params;
        const out = await hit.route.handler(ctx);
        const res = out instanceof Response ? out : json(out ?? { ok: true });
        return withHeaders(res, cors);
      } catch (e) {
        return withHeaders(errorResponse(e), cors);
      }
    }

    // Static site. /app and /app/anything serve the web app's index once it exists.
    let res = await env.ASSETS.fetch(req);
    if (res.status === 404 && path.startsWith('/app')) {
      res = await env.ASSETS.fetch(new Request(new URL('/app/', url), req));
    }
    if (res.status === 404) res = await env.ASSETS.fetch(new Request(new URL('/', url), req));
    return res;
  },

  // Daily housekeeping (see [triggers] in wrangler.toml).
  async scheduled(event, env) {
    const t = now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t),
      env.DB.prepare('DELETE FROM rate_limits WHERE reset_at < ?').bind(t),
      env.DB.prepare('DELETE FROM codes WHERE expires_at < ?').bind(t),
      env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE status = 'pending' AND created_at < ?").bind(t - 3600e3),
      env.DB.prepare("UPDATE counsel_bookings SET status = 'cancelled' WHERE status = 'pending' AND created_at < ?").bind(t - 3600e3),
      env.DB.prepare('DELETE FROM notifications WHERE read = 1 AND created_at < ?').bind(t - 90 * 864e5),
      // files uploaded but never attached to anything after a day
      env.DB.prepare(
        `DELETE FROM media WHERE created_at < ? AND purpose IN ('photo','post','reel','plan')
           AND key NOT IN (SELECT media_key FROM photos) AND key NOT IN (SELECT media_key FROM posts WHERE media_key IS NOT NULL)
           AND key NOT IN (SELECT cover_key FROM plans WHERE cover_key IS NOT NULL) RETURNING key`
      ).bind(t - 864e5),
    ]).then(async (res) => {
      const orphans = (res[6].results || []).map((r) => r.key);
      if (orphans.length) await env.MEDIA.delete(orphans.slice(0, 1000));
    });
  },
};
