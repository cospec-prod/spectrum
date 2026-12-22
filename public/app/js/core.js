// Shared helpers for the Spectrum web app: API calls, state, routing, UI bits.

export const S = { me: null, opts: null, counts: { unread: 0, unread_messages: 0, likes_waiting: 0 } };

// ---------- API ----------
export class ApiError extends Error {
  constructor(status, data) { super((data && data.error) || 'Something went wrong'); this.status = status; this.data = data || {}; this.field = this.data.field; }
}
export async function api(method, path, body) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(path, opt); } catch { throw new ApiError(0, { error: "You're offline. Check your connection." }); }
  const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (r.status === 401 && !path.startsWith('/api/auth/') && S.me) { S.me = null; go('/app/login'); }
  if (!r.ok) throw new ApiError(r.status, data);
  return data;
}
export const GET = (p) => api('GET', p);
export const POST = (p, b = {}) => api('POST', p, b);
export const PATCH = (p, b) => api('PATCH', p, b);
export const PUT = (p, b) => api('PUT', p, b);
export const DEL = (p, b) => api('DELETE', p, b);

export async function upload(file, purpose) {
  const r = await fetch('/api/media?purpose=' + purpose, { method: 'POST', headers: { 'content-type': file.type }, body: file, credentials: 'same-origin' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data);
  return data;
}

// Shrinks big photos before upload (keeps them sharp, saves data).
export async function shrinkImage(file, max = 1600) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (s === 1 && file.size < 1.5e6) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.86));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

export async function loadMe() {
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    S.me = r.ok ? await r.json() : null;
  } catch { S.me = null; }
  return S.me;
}
export async function loadOpts() {
  if (!S.opts) S.opts = await GET('/api/options');
  return S.opts;
}
export const label = (list, key) => {
  const f = (list || []).find((x) => (Array.isArray(x) ? x[0] : x) === key);
  return f ? (Array.isArray(f) ? f[1] : f) : key;
};
export const keys = (list) => (list || []).map((x) => (Array.isArray(x) ? x[0] : x));

// ---------- text helpers ----------
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function ago(t) {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  if (s < 7 * 86400) return Math.floor(s / 86400) + 'd';
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
export const when = (t) => new Date(t).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const time = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const rupees = (paise) => (paise ? '₹' + (paise / 100).toLocaleString('en-IN') : 'Free');
export const HOUSES = { gulabi: ['House of Gulabi', '#ff4fa3', '🌸'], kesari: ['House of Kesari', '#ff9a3c', '🔥'], neel: ['House of Neel', '#3ee0ff', '🌊'], hara: ['House of Hara', '#3ddc84', '🌿'] };
export const houseTag = (h) => (h && HOUSES[h] ? `<span class="house-tag" style="background:${HOUSES[h][1]}22;color:${HOUSES[h][1]}">${HOUSES[h][2]} ${HOUSES[h][0].replace('House of ', '')}</span>` : '');

const GRADS = [['#ff4fa3', '#b69cff'], ['#ffb03c', '#ff4fa3'], ['#3ee0ff', '#6b8cff'], ['#3ddc84', '#3ee0ff'], ['#b69cff', '#3ee0ff'], ['#ffd23c', '#ff9a3c']];
export function avatar(p, size = 40) {
  const name = (p && p.name) || '?';
  const url = p && (p.avatar || (p.photos && p.photos[0] && p.photos[0].url));
  const st = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px`;
  if (url) return `<img class="av" src="${esc(url)}" alt="" style="${st}" loading="lazy">`;
  if (p && p.photos_locked) return `<span class="av lock" style="${st}">${icon('lock', size > 50 ? '' : 'sm')}</span>`;
  const g = GRADS[[...String(p && p.id || name)].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADS.length];
  return `<span class="av ini" style="${st};--a:${g[0]};--b:${g[1]}">${esc(name.trim()[0] || '?').toUpperCase()}</span>`;
}
export const tick = (p) => (p && p.verified ? '<span class="verified" title="Verified">✓</span>' : '');

// ---------- icons ----------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  reel: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 8h18M8 3l3 5M14 3l3 5"/><path d="m10 12 5 3-5 3z" fill="currentColor"/>',
  ticket: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="m12 12.4 1 2.1 2.1 1-2.1 1-1 2.1-1-2.1-2.1-1 2.1-1z" fill="currentColor" stroke-width="1.2"/>',
  hands: '<circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.6"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c2.8 0 5 2 5 5"/>',
  flame: '<path d="M12 21c-4 0-7-2.8-7-6.6 0-3.2 2.2-5.4 3.6-7 .3 2 1.4 3.2 2.6 3.2-1-3.6.4-6.7 3.3-8.6-.3 3 1.6 4.8 3 6.6 1.2 1.6 1.5 3 1.5 4.6C19 18.2 16 21 12 21z"/>',
  chat: '<path d="M7.5 18.5 3.5 21.5V6.5a2.5 2.5 0 0 1 2.5-2.5h12a2.5 2.5 0 0 1 2.5 2.5v9.5a2.5 2.5 0 0 1-2.5 2.5z"/><path d="M8 9.5h8M8 13.5h5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  heart: '<path d="M12 20s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9z"/>',
  heartf: '<path d="M12 20s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9z" fill="currentColor"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="currentColor"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  send: '<path d="m4 12 16-8-6 17-3-7z" fill="currentColor" stroke="none"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 13.7c2 .8 3.5 2.9 3.5 5.3"/>',
  shield: '<path d="M12 3 20 6v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  sparkle: '<path d="M12 3c.6 4.4 2.6 6.4 7 7-4.4.6-6.4 2.6-7 7-.6-4.4-2.6-6.4-7-7 4.4-.6 6.4-2.6 7-7z" fill="currentColor"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  comment: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="m17 9 5 5M22 9l-5 5"/>',
  arrowl: '<path d="M15 6l-6 6 6 6"/>',
  arrowr: '<path d="M9 6l6 6-6 6"/>',
  crown: '<path d="m3 7 4.5 4L12 4l4.5 7L21 7l-2 11H5z"/>',
  locate: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
};
export const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;

// ---------- toasts, sheets, confirm ----------
export function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), 3200);
}
export const oops = (e) => toast(e && e.message ? e.message : 'Something went wrong', true);

export function sheet(html, onMount, onClose) {
  const s = document.createElement('div');
  s.className = 'scrim';
  s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="iconbtn x" data-close aria-label="Close">${icon('x')}</button>${html}</div>`;
  let closed = false;
  const close = () => { if (closed) return; closed = true; s.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(s);
  const box = s.querySelector('.sheet');
  if (onMount) onMount(box, close);
  const f = box.querySelector('input,textarea,select');
  if (f && matchMedia('(min-width:769px)').matches) f.focus();
  return close;
}
export function ask(title, text, okLabel = 'Yes', danger = false) {
  return new Promise((res) => {
    let answer = false;
    sheet(`<h2>${esc(title)}</h2><p class="mut">${esc(text)}</p><div class="acts"><button class="btn g" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'p'}" data-yes>${esc(okLabel)}</button></div>`, (box, cl) => {
      box.querySelector('[data-no]').onclick = () => cl();
      box.querySelector('[data-yes]').onclick = () => { answer = true; cl(); };
    }, () => res(answer));
  });
}

// Report + block sheet, used on profiles, posts, chats.
export async function reportSheet(type, id, { block = true } = {}) {
  const o = await loadOpts();
  sheet(`<h2>Report</h2><p class="mut" style="margin-bottom:14px">Reports are private. Our safety team reviews every one.</p>
    <div id="rs">${o.report_reasons.map(([k, l]) => `<button class="opt" data-k="${k}">${esc(l)}</button>`).join('')}</div>
    <label class="f"><span>Anything else? (optional)</span><textarea class="inp" id="rd" maxlength="1000"></textarea></label>
    ${type === 'user' && block ? `<div class="toggle"><div><b>Also block them</b><small>They won't see you anywhere</small></div><label class="sw"><input type="checkbox" id="rb" checked><i></i></label></div>` : ''}
    <div class="acts"><button class="btn p" id="rsend" disabled>Send report</button></div>`, (box, close) => {
    let reason = null;
    box.querySelectorAll('#rs .opt').forEach((b) => b.onclick = () => {
      box.querySelectorAll('#rs .opt').forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true'); reason = b.dataset.k; box.querySelector('#rsend').disabled = false;
    });
    box.querySelector('#rsend').onclick = async () => {
      try {
        const rb = box.querySelector('#rb');
        await POST('/api/reports', { target_type: type, target_id: id, reason, details: box.querySelector('#rd').value, also_block: rb ? rb.checked : false });
        close(); toast('Thanks. Our safety team will review this.');
        if (rb && rb.checked) go('/app');
      } catch (e) { oops(e); }
    };
  });
}

// ---------- routing ----------
const routes = [];
export const route = (pattern, view) => routes.push([new RegExp('^' + pattern.replace(/:(\w+)/g, '([^/]+)') + '/?$'), view]);
let current = null;
export function go(path, { replace = false } = {}) {
  if (path === location.pathname + location.search && !replace) return render();
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  render();
}
export async function render() {
  if (current && current.unmount) { try { current.unmount(); } catch {} }
  current = null;
  const path = location.pathname;
  for (const [re, view] of routes) {
    const m = path.match(re);
    if (m) {
      document.body.className = '';
      const v = await view(...m.slice(1).map(decodeURIComponent));
      current = v;
      return;
    }
  }
  go('/app', { replace: true });
}
export const setCurrent = (v) => { current = v; };
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/app"]');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  go(a.getAttribute('href'));
});
window.addEventListener('popstate', render);

// Fills <form> controls by name into an object.
export function formData(root) {
  const o = {};
  root.querySelectorAll('[name]').forEach((el) => {
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else o[el.name] = el.value.trim();
  });
  return o;
}
export function showFieldError(root, e) {
  root.querySelectorAll('.inp.err').forEach((x) => x.classList.remove('err'));
  if (e && e.field) {
    const el = root.querySelector(`[name="${e.field}"]`);
    if (el) { el.classList.add('err'); el.focus && el.focus(); }
  }
  oops(e);
}

// Chips that toggle (single or multi select). Returns getter.
export function chipGroup(el, { multi = false, max = 99, onChange } = {}) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    const on = b.getAttribute('aria-pressed') === 'true';
    if (!multi) el.querySelectorAll('[data-v]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
    if (multi && !on && el.querySelectorAll('[aria-pressed=true]').length >= max) return toast(`Pick up to ${max}`);
    b.setAttribute('aria-pressed', multi ? String(!on) : 'true');
    onChange && onChange();
  });
  return () => {
    const v = [...el.querySelectorAll('[aria-pressed=true]')].map((x) => x.dataset.v);
    return multi ? v : v[0] || null;
  };
}
export const chipsHtml = (list, selected = [], cls = 'chip') => {
  const sel = Array.isArray(selected) ? selected : [selected];
  return list.map((x) => {
    const [k, l] = Array.isArray(x) ? x : [x, x];
    return `<button type="button" class="${cls}" data-v="${esc(k)}" aria-pressed="${sel.includes(k)}">${esc(l)}</button>`;
  }).join('');
};

export async function locate() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('Location is not available on this device'));
    navigator.geolocation.getCurrentPosition((p) => res({ lat: +p.coords.latitude.toFixed(4), lng: +p.coords.longitude.toFixed(4) }),
      () => rej(new Error("Couldn't get your location. Allow it in your browser, or type your city.")), { timeout: 10000 });
  });
}
