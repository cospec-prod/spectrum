// Spectrum on Node (Render, Railway, a VPS...) with Turso as the database.
// Runs the exact same app code as the Cloudflare version (src/), with small
// adapters for the database, file storage, live chat and static files.
//
//   TURSO_DATABASE_URL=libsql://...  TURSO_AUTH_TOKEN=...  node server/server.js
//   (or TURSO_DATABASE_URL=file:local.db for a database file on your computer)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import worker from '../src/index.js';
import { makeDB } from './db.js';
import { makeMediaStore, setupMediaTables } from './media-store.js';
import { CHAT, attachSocket } from './chat-hub.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8787);

// ---------- settings ----------
const url = process.env.TURSO_DATABASE_URL || 'file:' + path.join(ROOT, 'local.db');
const DB = makeDB({ url, authToken: process.env.TURSO_AUTH_TOKEN });
const env = {
  APP_NAME: 'Spectrum',
  DEV_MODE: 'false',
  ADMIN_EMAILS: '',
  CORS_ORIGINS: '',
  ...process.env,
  DB,
  MEDIA: makeMediaStore(DB.client),
  CHAT,
  ASSETS: { fetch: serveStatic },
};

// ---------- database setup: run any migrations not yet applied ----------
async function migrate() {
  const c = DB.client;
  await c.execute('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const done = new Set((await c.execute('SELECT name FROM _migrations')).rows.map((r) => r.name));
  const files = fs.readdirSync(path.join(ROOT, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    await c.executeMultiple(fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8'));
    await c.execute({ sql: 'INSERT INTO _migrations (name, applied_at) VALUES (?, ?)', args: [f, Date.now()] });
    console.log('Applied migration', f);
  }
  await setupMediaTables(c);
}

// ---------- static files (landing page and web app) ----------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml',
};

async function serveStatic(req) {
  let p;
  try { p = decodeURIComponent(new URL(req.url).pathname); } catch { return new Response('Not found', { status: 404 }); }
  let file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) return new Response('Not found', { status: 404 });
  try {
    let st = fs.statSync(file, { throwIfNoEntry: false });
    if (st && st.isDirectory()) { file = path.join(file, 'index.html'); st = fs.statSync(file, { throwIfNoEntry: false }); }
    if (!st && fs.existsSync(file + '.html')) { file += '.html'; st = fs.statSync(file); }
    if (!st || !st.isFile()) return new Response('Not found', { status: 404 });
    const ext = path.extname(file).toLowerCase();
    const headers = {
      'content-type': TYPES[ext] || 'application/octet-stream',
      'content-length': String(st.size),
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    };
    if (req.method === 'HEAD') return new Response(null, { headers });
    return new Response(Readable.toWeb(fs.createReadStream(file)), { headers });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

// ---------- Node request <-> web Request/Response ----------
function toRequest(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (k === 'cf-connecting-ip') continue; // never trust this from outside
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x)); else if (v != null) headers.set(k, v);
  }
  // The app's rate limits read the visitor's IP from here.
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  headers.set('cf-connecting-ip', fwd || req.socket.remoteAddress || 'local');
  const init = { method: req.method, headers };
  if (!['GET', 'HEAD'].includes(req.method)) { init.body = Readable.toWeb(req); init.duplex = 'half'; }
  return new Request(`${proto}://${host}${req.url}`, init);
}

async function sendResponse(res, out) {
  const headers = {};
  out.headers.forEach((v, k) => { if (k !== 'set-cookie') headers[k] = v; });
  const cookies = out.headers.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(out.status, headers);
  if (!out.body) { res.end(); return; }
  const body = Readable.fromWeb(out.body);
  body.on('error', () => res.destroy());
  res.on('close', () => body.destroy());
  body.pipe(res);
}

const execCtx = { waitUntil: (p) => Promise.resolve(p).catch((e) => console.error('background task failed', e)) };

const server = http.createServer(async (req, res) => {
  try {
    await sendResponse(res, await worker.fetch(toRequest(req), env, execCtx));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
    res.end('{"error":"Something went wrong on our side. Please try again."}');
  }
});

// ---------- live chat (WebSockets) ----------
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
server.on('upgrade', async (req, socket, head) => {
  try {
    const out = await worker.fetch(toRequest(req), env, execCtx);
    const ticket = out.headers.get('x-ws-ticket');
    if (!ticket) {
      const text = await out.text().catch(() => '');
      socket.end(`HTTP/1.1 ${out.status} Error\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => attachSocket(ticket, ws));
  } catch (e) {
    console.error(e);
    socket.destroy();
  }
});

// Keep sockets alive through proxies (Render closes idle connections).
setInterval(() => {
  for (const ws of wss.clients) { try { ws.ping(); } catch {} }
}, 30000).unref();

// ---------- daily housekeeping (same job as the Cloudflare cron) ----------
async function housekeeping() {
  try { await worker.scheduled({}, env, execCtx); console.log('Housekeeping done'); }
  catch (e) { console.error('Housekeeping failed', e); }
}

await migrate();
server.listen(PORT, () => {
  console.log(`Spectrum running on port ${PORT} (database: ${url.startsWith('file:') ? 'local file' : 'Turso'})`);
  setTimeout(housekeeping, 60000).unref();
  setInterval(housekeeping, 24 * 3600e3).unref();
});
