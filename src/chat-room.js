// One Durable Object per conversation. It holds the open WebSockets and pushes
// new messages and typing signals to everyone in the chat. Messages themselves
// are saved in D1 by the Worker; this object only relays them live.
// Uses WebSocket hibernation, so idle chats cost nothing.

export class ChatRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const userId = req.headers.get('x-user-id');
      const pair = new WebSocketPair();
      this.state.acceptWebSocket(pair[1], [userId]);
      pair[1].serializeAttachment({ userId });
      this.broadcast({ type: 'presence', user_id: userId, online: true }, pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/broadcast' && req.method === 'POST') {
      const event = await req.json();
      this.broadcast(event);
      return new Response('ok');
    }
    if (url.pathname === '/kick' && req.method === 'POST') {
      // someone left / was removed: close their sockets
      const { user_id } = await req.json();
      for (const ws of this.state.getWebSockets(user_id)) ws.close(4003, 'removed');
      return new Response('ok');
    }
    if (url.pathname === '/online') {
      const ids = [...new Set(this.state.getWebSockets().map((ws) => (ws.deserializeAttachment() || {}).userId))];
      return Response.json({ online: ids });
    }
    return new Response('Not found', { status: 404 });
  }

  broadcast(event, except) {
    const msg = JSON.stringify(event);
    for (const ws of this.state.getWebSockets()) {
      if (ws === except) continue;
      try { ws.send(msg); } catch { /* socket already closing */ }
    }
  }

  async webSocketMessage(ws, raw) {
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    const { userId } = ws.deserializeAttachment() || {};
    if (data.type === 'typing') this.broadcast({ type: 'typing', user_id: userId, typing: !!data.typing }, ws);
    else if (data.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
  }

  async webSocketClose(ws, code) {
    const { userId } = ws.deserializeAttachment() || {};
    this.broadcast({ type: 'presence', user_id: userId, online: false }, ws);
    try { ws.close(code === 1006 ? 1000 : code); } catch {}
  }

  async webSocketError(ws) {
    try { ws.close(1011, 'error'); } catch {}
  }
}
