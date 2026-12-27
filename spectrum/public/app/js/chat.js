// Chat list and live conversations.
import { S, GET, POST, DEL, upload, shrinkImage, esc, icon, avatar, tick, ago, time, toast, oops, sheet, ask, reportSheet, go } from './core.js';
import { page, loading, refreshCounts } from './layout.js';

export async function chatsView() {
  loading('/app/chats');
  const r = await GET('/api/conversations');
  const row = (c) => {
    const who = c.kind === 'dm' ? c.with : null;
    const last = c.last ? (c.last.deleted ? 'Message unsent' : c.last.body || (c.last.has_media ? '📷 Photo' : '')) : c.kind === 'dm' ? 'Say hi 👋' : 'Be the first to say something';
    const mine = c.last && c.last.sender_id === S.me.account.id;
    return `<a class="li" href="/app/chats/${c.id}">${who ? avatar(who, 52) : `<span style="width:52px;height:52px;border-radius:16px;display:grid;place-items:center;font-size:24px;background:${esc(c.space.color)}22;flex:none">${esc(c.space.emoji)}</span>`}
      <div class="tx"><b>${esc(who ? who.name : c.space.name)}${who ? tick(who) : ''}</b><small style="${c.unread ? 'color:#fff;font-weight:700' : ''}">${mine ? 'You: ' : ''}${esc(last)}</small></div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px"><span class="tag">${c.last ? ago(c.last.created_at) : ''}</span>${c.unread ? `<span class="badge" style="position:static">${c.unread}</span>` : ''}</div></a>`;
  };
  const dms = r.conversations.filter((c) => c.kind === 'dm'), sp = r.conversations.filter((c) => c.kind === 'space');
  page(`<div class="phead"><h1>Chats</h1><a class="btn g sm" href="/app/matches">Your people</a></div>
    ${r.conversations.length ? `${dms.length ? `<div class="list">${dms.map(row).join('')}</div>` : ''}
      ${sp.length ? `<div class="section"><h3>Spaces</h3><a href="/app/connect" onclick="try{sessionStorage.setItem('sp_ctab','spaces')}catch(e){}">Find more</a></div><div class="list">${sp.map(row).join('')}</div>` : ''}`
    : `<div class="empty"><div class="big">💬</div><b>No chats yet</b>Match in Unwind, connect in Connect, or join a space.<br><a class="btn p" href="/app/unwind">Go to Unwind</a></div>`}`, { tab: '/app/chats' });
}

export async function chatView(id) {
  loading('/app/chats');
  let list;
  try { list = await GET('/api/conversations'); } catch (e) { oops(e); return; }
  const c = list.conversations.find((x) => x.id === id);
  if (!c) { page(`<div class="empty"><div class="big">🫥</div><b>Chat not found</b>It may have ended.<br><a class="btn g" href="/app/chats">Back to chats</a></div>`, { tab: '/app/chats' }); return; }
  const meId = S.me.account.id;
  const who = c.kind === 'dm' ? c.with : null;
  page('', { tab: '/app/chats', cls: 'full' });
  document.body.classList.add('in-chat');
  const main = document.getElementById('main');
  main.innerHTML = `<div class="chat">
    <div class="chat-h"><a class="iconbtn" href="/app/chats" aria-label="Back">${icon('back')}</a>
      ${who ? `<a href="/app/u/${who.id}">${avatar(who, 40)}</a>` : `<span style="width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-size:20px;background:${esc(c.space.color)}22">${esc(c.space.emoji)}</span>`}
      <div class="tx"><b class="one">${esc(who ? who.name : c.space.name)}${who ? tick(who) : ''}</b><small class="one" id="st">${who ? (who.closeted ? 'Closeted · be kind with their privacy' : esc(who.city || '')) : 'Space chat'}</small></div>
      <button class="iconbtn" id="mo" aria-label="More">${icon('more')}</button></div>
    <div class="msgs" id="ms"><div class="spin"></div></div>
    <div class="typing" id="ty"></div>
    <form class="chat-f" id="cf"><label class="iconbtn attach" aria-label="Send a photo">${icon('image')}<input type="file" accept="image/*" id="img"></label>
      <textarea id="tx" rows="1" maxlength="2000" placeholder="Message"></textarea><button class="send" aria-label="Send">${icon('send')}</button></form></div>`;
  const ms = main.querySelector('#ms'), tx = main.querySelector('#tx'), ty = main.querySelector('#ty');
  let msgs = [], hasMore = false, otherRead = 0, names = {};

  // names for space chats
  const nameOf = (uid) => names[uid] || 'Member';
  async function loadNames(ids) {
    const need = [...new Set(ids)].filter((u) => u !== meId && !names[u]);
    await Promise.all(need.slice(0, 30).map(async (u) => { try { const p = await GET('/api/users/' + u); names[u] = p.name; } catch { names[u] = 'Member'; } }));
  }

  const msgHtml = (m, i) => {
    const prev = msgs[i - 1];
    const day = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
    const me = m.sender_id === meId;
    const showName = c.kind === 'space' && !me && (!prev || prev.sender_id !== m.sender_id || day);
    return `${day ? `<div class="day">${new Date(m.created_at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</div>` : ''}
      <div class="msg ${me ? 'me' : ''} ${m.deleted ? 'del' : ''}" data-id="${m.id}" title="${time(m.created_at)}">${showName ? `<a class="who" href="/app/u/${m.sender_id}">${esc(nameOf(m.sender_id))}</a>` : ''}${m.deleted ? 'Message unsent' : `${m.media_url ? `<img src="${esc(m.media_url)}" alt="">` : ''}${m.body ? esc(m.body) : ''}`}</div>`;
  };
  function drawAll(keepBottom = true) {
    const lastMine = [...msgs].reverse().find((m) => m.sender_id === meId && !m.deleted);
    ms.innerHTML = (hasMore ? '<button class="btn g sm" id="older" style="align-self:center;margin-bottom:10px">Load earlier</button>' : '') +
      (msgs.length ? msgs.map(msgHtml).join('') : `<div class="empty" style="padding:40px 10px"><div class="big">👋</div><b>${who ? 'Say hi to ' + esc(who.name) : 'Start the conversation'}</b>${who ? 'Something from their profile is a great opener.' : ''}</div>`) +
      (c.kind === 'dm' && lastMine && otherRead >= lastMine.created_at ? '<div class="msg-t me">Seen</div>' : '');
    if (keepBottom) ms.scrollTop = ms.scrollHeight;
    const o = ms.querySelector('#older'); if (o) o.onclick = loadOlder;
  }
  async function loadOlder() {
    const h = ms.scrollHeight;
    const r = await GET(`/api/conversations/${id}/messages?before=${msgs[0].created_at}`);
    if (c.kind === 'space') await loadNames(r.messages.map((m) => m.sender_id));
    msgs = [...r.messages, ...msgs]; hasMore = r.has_more; drawAll(false);
    ms.scrollTop = ms.scrollHeight - h;
  }
  const markRead = () => POST(`/api/conversations/${id}/read`).then(refreshCounts).catch(() => {});

  try {
    const r = await GET(`/api/conversations/${id}/messages`);
    msgs = r.messages; hasMore = r.has_more;
    otherRead = r.read_by[0] ? r.read_by[0].last_read : 0;
    if (c.kind === 'space') await loadNames(msgs.map((m) => m.sender_id));
    drawAll(); markRead();
  } catch (e) { oops(e); }

  // live updates
  let ws = null, closed = false, retry = 0, typingTimer = null, lastTyping = 0;
  function connect() {
    if (closed) return;
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/conversations/${id}/ws`);
    ws.onopen = () => { retry = 0; };
    ws.onmessage = async (ev) => {
      let e; try { e = JSON.parse(ev.data); } catch { return; }
      if (e.type === 'message' && !msgs.some((m) => m.id === e.message.id)) {
        if (c.kind === 'space') await loadNames([e.message.sender_id]);
        msgs.push(e.message); ty.textContent = ''; drawAll();
        if (e.message.sender_id !== meId && document.visibilityState === 'visible') markRead();
      }
      if (e.type === 'typing' && e.user_id !== meId) {
        ty.textContent = e.typing ? `${who ? who.name : nameOf(e.user_id)} is typing…` : '';
        clearTimeout(typingTimer); typingTimer = setTimeout(() => (ty.textContent = ''), 5000);
      }
      if (e.type === 'read' && e.user_id !== meId) { otherRead = e.at; drawAll(); }
      if (e.type === 'deleted') { const m = msgs.find((x) => x.id === e.message_id); if (m) { m.deleted = true; m.body = null; m.media_url = null; drawAll(false); } }
      if (e.type === 'presence' && who && e.user_id === who.id) main.querySelector('#st').textContent = e.online ? 'Online now' : 'Offline';
    };
    ws.onclose = (ev) => { if (closed || ev.code === 4003) return; setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++)); };
  }
  connect();
  const sendTyping = (on) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'typing', typing: on })); };

  tx.addEventListener('input', () => {
    tx.style.height = 'auto'; tx.style.height = Math.min(140, tx.scrollHeight) + 'px';
    if (Date.now() - lastTyping > 2500) { lastTyping = Date.now(); sendTyping(true); }
  });
  tx.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(min-width:769px)').matches) { e.preventDefault(); main.querySelector('#cf').requestSubmit(); } });
  async function send(body, media_key) {
    try {
      const m = await POST(`/api/conversations/${id}/messages`, { body, media_key });
      if (!msgs.some((x) => x.id === m.id)) { msgs.push(m); drawAll(); }
      sendTyping(false);
    } catch (e) { oops(e); }
  }
  main.querySelector('#cf').onsubmit = (e) => {
    e.preventDefault();
    const body = tx.value.trim(); if (!body) return;
    tx.value = ''; tx.style.height = 'auto'; send(body);
  };
  main.querySelector('#img').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const up = await upload(await shrinkImage(f, 1400), 'chat'); await send(null, up.key); } catch (er) { oops(er); }
    e.target.value = '';
  };
  ms.addEventListener('click', async (e) => {
    const el = e.target.closest('.msg.me:not(.del)'); if (!el) return;
    if (await ask('Unsend this message?', 'It will be removed for everyone.', 'Unsend', true)) {
      try { await DEL('/api/messages/' + el.dataset.id); const m = msgs.find((x) => x.id === el.dataset.id); m.deleted = true; drawAll(false); } catch (er) { oops(er); }
    }
  });
  main.querySelector('#mo').onclick = () => {
    sheet(`<div class="menu">
      ${who ? `<button data-m="prof">${icon('users')} View profile</button>` : `<button data-m="leave" class="red">${icon('out')} Leave space</button>`}
      <button data-m="mute">${icon(c.muted ? 'sound' : 'mute')} ${c.muted ? 'Unmute' : 'Mute'}</button>
      ${who ? `<button data-m="unmatch" class="red">${icon('x')} Unmatch</button><button data-m="block" class="red">${icon('ban')} Block</button><button data-m="report" class="red">${icon('flag')} Report</button>` : ''}</div>`, (box, close) => {
      box.onclick = async (e) => {
        const m = e.target.closest('[data-m]'); if (!m) return; close();
        try {
          if (m.dataset.m === 'prof') go('/app/u/' + who.id);
          if (m.dataset.m === 'mute') { await POST(`/api/conversations/${id}/mute`, { muted: !c.muted }); c.muted = !c.muted; toast(c.muted ? 'Muted' : 'Unmuted'); }
          if (m.dataset.m === 'leave' && (await ask('Leave this space?', 'You can join again anytime.', 'Leave', true))) { await POST(`/api/spaces/${c.space.id}/leave`); go('/app/chats'); }
          if (m.dataset.m === 'unmatch' && (await ask(`Unmatch ${who.name}?`, 'The chat will close for both of you.', 'Unmatch', true))) {
            const ms2 = await GET('/api/matches'); const mt = ms2.matches.filter((x) => x.person.id === who.id);
            for (const x of mt) await DEL('/api/matches/' + x.match_id);
            toast('Unmatched'); go('/app/chats');
          }
          if (m.dataset.m === 'block' && (await ask(`Block ${who.name}?`, "They won't see you anywhere, and this chat ends.", 'Block', true))) { await POST('/api/blocks/' + who.id); toast('Blocked'); go('/app/chats'); }
          if (m.dataset.m === 'report') reportSheet('user', who.id);
        } catch (er) { oops(er); }
      };
    });
  };
  return { unmount: () => { closed = true; if (ws) ws.close(); clearTimeout(typingTimer); } };
}
