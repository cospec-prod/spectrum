// Small HTTP toolkit: JSON replies, errors, a router and CORS.

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const bad = (msg, extra) => new HttpError(400, msg, extra);
export const unauthorized = (msg = 'Please log in') => new HttpError(401, msg);
export const forbidden = (msg = "You can't do that") => new HttpError(403, msg);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);
export const conflict = (msg) => new HttpError(409, msg);
export const tooMany = (msg = 'Too many attempts. Try again in a few minutes.') => new HttpError(429, msg);

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export async function readJson(req) {
  const type = req.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw bad('Send JSON with Content-Type: application/json');
  const len = +(req.headers.get('content-length') || 0);
  if (len > 256 * 1024) throw bad('Request too large');
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw 0;
    return body;
  } catch {
    throw bad('Invalid JSON');
  }
}

// Router: add(method, '/api/things/:id', handler). Handlers get (ctx) and return a Response or data.
export class Router {
  constructor() { this.routes = []; }
  add(method, path, handler, opts = {}) {
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    this.routes.push({ method, re, keys, handler, opts });
    return this;
  }
  get(p, h, o) { return this.add('GET', p, h, o); }
  post(p, h, o) { return this.add('POST', p, h, o); }
  patch(p, h, o) { return this.add('PATCH', p, h, o); }
  put(p, h, o) { return this.add('PUT', p, h, o); }
  del(p, h, o) { return this.add('DELETE', p, h, o); }
  match(method, pathname) {
    let pathHit = false;
    for (const r of this.routes) {
      const m = pathname.match(r.re);
      if (!m) continue;
      pathHit = true;
      if (r.method !== method) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
    return pathHit ? { methodNotAllowed: true } : null;
  }
}

export function corsHeaders(req, env) {
  const origin = req.headers.get('origin');
  if (!origin) return {};
  const allowed = (env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'content-type, authorization, x-requested-with',
    'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

export const qs = (url, key, def) => {
  const v = url.searchParams.get(key);
  return v === null || v === '' ? def : v;
};
export const qint = (url, key, def, min, max) => {
  const v = parseInt(url.searchParams.get(key), 10);
  if (Number.isNaN(v)) return def;
  return Math.min(max, Math.max(min, v));
};
