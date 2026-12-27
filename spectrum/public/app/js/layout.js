// Page frame and badge counters, shared by every screen.
import { S, GET, icon, avatar, esc } from './core.js';

const TABS = [
  ['/app/reel', 'Reel', 'reel'], ['/app/real', 'Real', 'ticket'], ['/app', 'Home', 'home'],
  ['/app/connect', 'Connect', 'hands'], ['/app/unwind', 'Unwind', 'flame'],
];

// Renders the frame around a page and returns the main element.
export function page(html, { tab = '', cls = '', bare = false } = {}) {
  const me = S.me && S.me.profile;
  const c = S.counts;
  const b = (n) => (n ? `<span class="badge">${n > 99 ? '99+' : n}</span>` : '');
  const nav = (href, lbl, ic, badge = '') => `<a href="${href}" ${tab === href ? 'aria-current="page"' : ''}>${icon(ic)}<span>${lbl}</span>${badge}</a>`;
  document.getElementById('app').innerHTML = `
  <div class="shell">
    <aside class="side">
      <a class="logo" href="/app"><b>S</b>SPECTRUM</a>
      <nav class="nav">
        ${TABS.map(([h, l, i]) => nav(h, l, i, h === '/app/unwind' ? `<span data-b="likes">${b(c.likes_waiting)}</span>` : '')).join('')}
        <div class="sep"></div>
        ${nav('/app/chats', 'Chats', 'chat', `<span data-b="msgs">${b(c.unread_messages)}</span>`)}
        ${nav('/app/notifications', 'Notifications', 'bell', `<span data-b="notes">${b(c.unread)}</span>`)}
        ${nav('/app/real/new', 'Host a plan', 'plus')}
        ${nav('/app/plus', S.me && S.me.plus && S.me.plus.active ? 'Plus is on' : 'Get Plus', 'crown')}
        ${S.me && S.me.account.role === 'admin' ? nav('/app/admin', 'Admin', 'shield') : ''}
      </nav>
      ${me ? `<a class="me" href="/app/me" ${tab === '/app/me' ? 'aria-current="page"' : ''}>${avatar(me, 38)}<div style="min-width:0"><b class="one">${esc(me.name)}</b><small class="one">${esc(S.me.level.name)} · ${me.glitter} Glitter</small></div></a>` : ''}
    </aside>
    <div>
      ${bare ? '' : `<header class="topbar">
        <a class="logo" href="/app"><b>S</b>SPECTRUM</a>
        <a class="iconbtn" href="/app/real/new" aria-label="Host a plan">${icon('plus')}</a>
        <a class="iconbtn" href="/app/notifications" aria-label="Notifications">${icon('bell')}<span data-b="notes">${b(c.unread)}</span></a>
        <a class="iconbtn" href="/app/chats" aria-label="Chats">${icon('chat')}<span data-b="msgs">${b(c.unread_messages)}</span></a>
        <a class="iconbtn" href="/app/me" aria-label="Your profile">${me ? avatar(me, 30) : icon('users')}</a>
      </header>`}
      <main class="main ${cls}" id="main">${html}</main>
    </div>
  </div>
  <nav class="tabbar">${TABS.map(([h, l, i]) => `<a href="${h}" ${tab === h ? 'aria-current="page"' : ''}>${icon(i)}${l}${h === '/app/unwind' ? `<span data-b="likes">${b(c.likes_waiting)}</span>` : ''}</a>`).join('')}</nav>`;
  window.scrollTo(0, 0);
  return document.getElementById('main');
}

export const loading = (tab, cls) => page('<div class="spin"></div>', { tab, cls });

// Badges refresh every 30 seconds without redrawing the page.
export async function refreshCounts() {
  if (!S.me) return;
  try {
    const n = await GET('/api/notifications');
    S.counts = { unread: n.unread, unread_messages: n.unread_messages, likes_waiting: n.likes_waiting };
    const b = (v) => (v ? `<span class="badge">${v > 99 ? '99+' : v}</span>` : '');
    document.querySelectorAll('[data-b=notes]').forEach((e) => (e.innerHTML = b(n.unread)));
    document.querySelectorAll('[data-b=msgs]').forEach((e) => (e.innerHTML = b(n.unread_messages)));
    document.querySelectorAll('[data-b=likes]').forEach((e) => (e.innerHTML = b(n.likes_waiting)));
  } catch {}
}

