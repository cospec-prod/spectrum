// Live chat for the Node server: one in-memory room per conversation.
// It answers the same calls the routes make to the Cloudflare Durable Object
// (/ws, /broadcast, /kick, /online). Messages are saved in the database by the
// routes; rooms only relay them live, so a restart just makes apps reconnect.
const rooms = new Map(); // convId -> Set of { ws, userId }
const tickets = new Map(); // one-time ticket -> { convId, userId, expires }

function roomOf(convId) {
  if (!rooms.has(convId)) rooms.set(convId, new Set());
  return rooms.get(convId);
}

function broadcast(convId, event, except) {
  const msg = JSON.stringify(event);
  for (const c of rooms.get(convId) || []) {
    if (c.ws === except) continue;
    try { c.ws.send(msg); } catch { /* closing */ }
  }
}

// Called by the server once the WebSocket upgrade is done.
export function attachSocket(ticket, ws) {
  const t = tickets.get(ticket);
  tickets.delete(ticket);
  if (!t || t.expires < Date.now()) { ws.close(4001, 'expired'); return; }
  const { convId, userId } = t;
  const client = { ws, userId };
  roomOf(convId).add(client);
  broadcast(convId, { type: 'presence', user_id: userId, online: true }, ws);
  ws.on('message', (raw) => {
    let data;
    try { data = JSON.parse(String(raw)); } catch { return; }
    if (data.type === 'typing') broadcast(convId, { type: 'typing', user_id: userId, typing: !!data.typing }, ws);
    else if (data.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
  });
  ws.on('close', () => {
    const room = rooms.get(convId);
    if (room) { room.delete(client); if (!room.size) rooms.delete(convId); }
    broadcast(convId, { type: 'presence', user_id: userId, online: false });
  });
  ws.on('error', () => { try { ws.close(1011); } catch {} });
}

// Same shape as env.CHAT on Cloudflare: CHAT.get(CHAT.idFromName(id)).fetch(...)
export const CHAT = {
  idFromName: (name) => name,
  get(convId) {
    return {
      async fetch(input, init = {}) {
        const req = input instanceof Request ? input : new Request(input, init);
        const path = new URL(req.url).pathname;
        if (path === '/ws') {
          // The real upgrade happens in server.js. Hand back a one-time ticket.
          const ticket = crypto.randomUUID();
          tickets.set(ticket, { convId, userId: req.headers.get('x-user-id'), expires: Date.now() + 15000 });
          return new Response(null, { status: 200, headers: { 'x-ws-ticket': ticket } });
        }
        if (path === '/broadcast') { broadcast(convId, await req.json()); return new Response('ok'); }
        if (path === '/kick') {
          const { user_id } = await req.json();
          for (const c of rooms.get(convId) || []) if (c.userId === user_id) c.ws.close(4003, 'removed');
          return new Response('ok');
        }
        if (path === '/online') {
          const ids = [...new Set([...(rooms.get(convId) || [])].map((c) => c.userId))];
          return Response.json({ online: ids });
        }
        return new Response('Not found', { status: 404 });
      },
    };
  },
};

setInterval(() => {
  const t = Date.now();
  for (const [k, v] of tickets) if (v.expires < t) tickets.delete(k);
}, 60000).unref();
