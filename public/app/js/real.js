// Real: browse plans, book (free or paid with Razorpay), host and manage plans.
import { S, GET, POST, PATCH, upload, shrinkImage, esc, icon, when, rupees, toast, oops, sheet, ask, chipsHtml, chipGroup, showFieldError, go, loadOpts, reportSheet } from './core.js';
import { page, loading } from './layout.js';

const EMO = { Parties: '🎉', Dinners: '🍜', Comedy: '🎤', Concerts: '🎵', Talks: '🗣️', Fitness: '🏃', Mind: '🌱', Events: '🎟️', Sports: '🏸', Workshops: '🎨', Trips: '⛰️', Food: '🥘', Wellness: '🧘', Fashion: '👗', Volunteer: '🤝', Gaming: '🎮' };

export function planCard(p) {
  const d = new Date(p.starts_at);
  return `<a class="plan" href="/app/real/${p.id}">
    <div class="d">${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="">` : ''}<small>${d.toLocaleDateString('en-IN', { weekday: 'short' }).toUpperCase()}</small><b>${d.getDate()}</b></div>
    <div class="tx"><div class="k">${EMO[p.category] || ''} ${esc(p.category)}</div><h4 class="one">${esc(p.title)}</h4>
    <div class="m one">${p.online ? 'Online' : esc(p.place || p.city || '')} · ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · ${p.going} going</div></div>
    <div class="pr">${p.my_booking && p.my_booking.status === 'confirmed' ? '<span class="pill ok">Going</span>' : rupees(p.price)}</div></a>`;
}

export async function realView() {
  loading('/app/real');
  const o = await loadOpts();
  let cat = '', free = false, q = '', after = 0, busy = false;
  const main = page(`
    <div class="phead"><h1>Real</h1><a class="btn g sm" href="/app/real/mine">My plans</a><a class="btn p sm" href="/app/real/new">${icon('plus', 'sm')} Host</a></div>
    <p class="mut" style="margin:-8px 0 16px">Less scrolling. More living. Every host is verified.</p>
    <input class="inp" id="q" placeholder="Search plans" style="margin-bottom:12px">
    <div class="strip" id="cats" style="margin-bottom:16px"><button class="chip" data-v="" aria-pressed="true">All</button>${o.plan_categories.map((c) => `<button class="chip" data-v="${c}" aria-pressed="false">${EMO[c] || ''} ${c}</button>`).join('')}<button class="chip" id="free" aria-pressed="false">Free only</button></div>
    <div class="list" id="pl"></div><div id="more"></div>`, { tab: '/app/real' });
  const pl = main.querySelector('#pl');
  async function load(reset) {
    if (busy) return; busy = true;
    if (reset) { after = 0; pl.innerHTML = '<div class="spin"></div>'; }
    try {
      const qs = new URLSearchParams();
      if (cat) qs.set('category', cat); if (free) qs.set('free', '1'); if (q) qs.set('q', q); if (after) qs.set('after', after);
      const r = await GET('/api/plans?' + qs);
      if (reset) pl.innerHTML = '';
      pl.insertAdjacentHTML('beforeend', r.plans.map(planCard).join(''));
      after = r.next_after;
      if (!pl.children.length) pl.innerHTML = `<div class="empty"><div class="big">🎟️</div><b>No plans here yet</b>Start one. Hosting earns 15 Glitter.<br><a class="btn p" href="/app/real/new">Host a plan</a></div>`;
    } catch (e) { oops(e); }
    busy = false;
  }
  main.querySelector('#cats').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'free') { free = !free; b.setAttribute('aria-pressed', String(free)); }
    else { main.querySelectorAll('#cats [data-v]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); cat = b.dataset.v; }
    load(true);
  };
  let t; main.querySelector('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value.trim(); load(true); }, 350); };
  const io = new IntersectionObserver((es) => { if (es[0].isIntersecting && after) load(); });
  io.observe(main.querySelector('#more'));
  load(true);
  return { unmount: () => io.disconnect() };
}

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = res; s.onerror = () => rej(new Error("Couldn't load the payment window. Check your connection."));
    document.head.appendChild(s);
  });
}
// Opens Razorpay Checkout and confirms the payment with our server.
export async function payWith(rz, description) {
  await loadRazorpay();
  return new Promise((res, rej) => {
    const me = S.me;
    const r = new window.Razorpay({
      key: rz.key, order_id: rz.order_id, amount: rz.amount, currency: rz.currency, name: rz.name, description,
      prefill: { email: me.account.email || '', contact: me.account.phone || '' }, theme: { color: '#e3297f' },
      handler: async (resp) => { try { res(await POST('/api/payments/verify', resp)); } catch (e) { rej(e); } },
      modal: { ondismiss: () => rej(new Error('Payment cancelled')) },
    });
    r.open();
  });
}

export async function planView(id) {
  loading('/app/real');
  let p;
  try { p = await GET('/api/plans/' + id); } catch (e) { if (e.status === 402) return go('/app/plus?next=' + encodeURIComponent(location.pathname), { replace: true }); page(`<div class="empty"><div class="big">🫥</div><b>Plan not found</b><a class="btn g" href="/app/real">Back to Real</a></div>`, { tab: '/app/real' }); return; }
  const mine = p.host.id === S.me.account.id;
  const booked = p.my_booking && p.my_booking.status === 'confirmed';
  const past = p.starts_at < Date.now();
  const main = page(`
    <div class="phead"><button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button><h1 class="one" style="font-size:22px">${esc(p.category)}</h1>
      <button class="iconbtn" id="mo" aria-label="More">${icon('more')}</button></div>
    <div class="cover">${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="">` : `<div style="display:grid;place-items:center;height:100%;font-size:80px">${EMO[p.category] || '🎟️'}</div>`}</div>
    ${p.status === 'cancelled' ? '<p class="pill bad" style="margin-bottom:10px">Cancelled</p>' : ''}
    <h1 style="font-size:30px">${esc(p.title)}</h1>
    <a href="/app/u/${p.host.id}" class="mut" style="display:block;margin-top:6px">Hosted by <b style="color:#fff">${esc(p.host.name)}</b>${p.host.verified ? '<span class="verified">✓</span>' : ''} · ${esc(p.host.level)}</a>
    <div class="facts">
      <div class="fact">${icon('clock')}<div><b>${when(p.starts_at)}</b>${p.ends_at ? `<div class="mut" style="font-size:13px">until ${when(p.ends_at)}</div>` : ''}</div></div>
      <div class="fact">${icon('pin')}<div><b>${p.online ? 'Online' : esc(p.place || p.city || 'Venue shared after booking')}</b><div class="mut" style="font-size:13px">${p.address ? esc(p.address) : p.online ? 'Link shared after booking' : 'Exact address shows once you book'}${p.distance_km != null ? ' · ' + p.distance_km + ' km away' : ''}</div></div></div>
      <div class="fact">${icon('users')}<div><b>${p.going} going</b>${p.spots_left != null ? `<div class="mut" style="font-size:13px">${p.spots_left} spots left</div>` : ''}</div></div>
    </div>
    ${p.description ? `<p style="white-space:pre-wrap;color:#d6d2e2">${esc(p.description)}</p>` : ''}
    ${mine ? `<div class="section"><h3>Guests</h3></div><div id="gl" class="list"><div class="spin"></div></div>` : ''}
    <div class="stick">
      ${mine ? `<a class="btn g" href="/app/real/${p.id}/edit">${icon('edit', 'sm')} Edit</a>${p.status === 'live' ? '<button class="btn danger" id="cx">Cancel plan</button>' : ''}`
        : booked ? `<span class="pill ok">${icon('check', 'sm')} You're going</span><button class="btn g" id="cb">Cancel booking</button>`
        : p.status !== 'live' || past ? '<button class="btn g" disabled>Not available</button>'
        : `<span class="pr">${rupees(p.price)}</span><button class="btn p" id="bk" ${p.spots_left === 0 ? 'disabled' : ''}>${p.spots_left === 0 ? 'Full' : p.price ? 'Book' : 'Join for free'}</button>`}
    </div>`, { tab: '/app/real' });

  if (mine) {
    GET(`/api/plans/${p.id}/guests`).then((r) => {
      main.querySelector('#gl').innerHTML = r.guests.length ? r.guests.map((g) => `<a class="li" href="/app/u/${g.user_id}"><div class="tx"><b>${esc(g.name)}</b><small>${g.qty} spot${g.qty > 1 ? 's' : ''}</small></div></a>`).join('') : '<p class="mut">No one yet. Share it in a space.</p>';
    }).catch(oops);
    const cx = main.querySelector('#cx');
    if (cx) cx.onclick = async () => {
      if (!(await ask('Cancel this plan?', 'Everyone booked will be told. Paid guests are refunded by our team.', 'Cancel plan', true))) return;
      try { await POST(`/api/plans/${p.id}/cancel`); toast('Plan cancelled'); planView(id); } catch (e) { oops(e); }
    };
  }
  const cb = main.querySelector('#cb');
  if (cb) cb.onclick = async () => {
    if (!(await ask('Cancel your booking?', p.price ? 'Our team will review your refund.' : 'You can book again if spots are left.', 'Cancel booking', true))) return;
    try { await POST(`/api/bookings/${p.my_booking.id}/cancel`); toast('Booking cancelled'); planView(id); } catch (e) { oops(e); }
  };
  const bk = main.querySelector('#bk');
  if (bk) bk.onclick = () => {
    sheet(`<h2>${esc(p.title)}</h2><p class="mut">${when(p.starts_at)}</p>
      <label class="f" style="margin-top:16px"><span>How many spots?</span><select class="inp" id="qty">${[1, 2, 3, 4, 5, 6].filter((n) => p.spots_left == null || n <= p.spots_left).map((n) => `<option>${n}</option>`).join('')}</select></label>
      <div class="acts"><button class="btn p" id="go">${p.price ? 'Pay ' + rupees(p.price) : 'Confirm'}</button></div>`, (box, close) => {
      const qty = box.querySelector('#qty'), b = box.querySelector('#go');
      qty.onchange = () => { if (p.price) b.textContent = 'Pay ' + rupees(p.price * +qty.value); };
      b.onclick = async () => {
        b.disabled = true;
        try {
          const r = await POST(`/api/plans/${p.id}/book`, { qty: +qty.value });
          if (r.status === 'pending' && r.razorpay) { close(); await payWith(r.razorpay, p.title); }
          else close();
          toast("You're going! 🎉 +10 Glitter"); planView(id);
        } catch (e) { oops(e); b.disabled = false; }
      };
    });
  };
  main.querySelector('#mo').onclick = () => sheet(`<div class="menu"><button data-m="share">${icon('send')} Copy link</button>${mine ? '' : `<button data-m="rep" class="red">${icon('flag')} Report plan</button>`}</div>`, (box, close) => {
    box.onclick = async (e) => {
      const m = e.target.closest('[data-m]'); if (!m) return; close();
      if (m.dataset.m === 'share') { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast(location.href); } }
      if (m.dataset.m === 'rep') reportSheet('plan', p.id);
    };
  });
}

export async function planFormView(id) {
  loading('/app/real');
  const o = await loadOpts();
  let p = {};
  if (id) { try { p = await GET('/api/plans/' + id); } catch (e) { oops(e); return go('/app/real'); } }
  const canCharge = S.me.profile.host_status === 'approved';
  const toLocal = (t) => (t ? new Date(t - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16) : '');
  const main = page(`
    <div class="phead"><button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button><h1>${id ? 'Edit plan' : 'Host a plan'}</h1></div>
    <form id="f" novalidate>
      <label class="f"><span>Cover photo (optional)</span><div class="cover" style="height:180px" id="cv">${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="">` : ''}<label class="add" style="position:absolute;inset:0;display:grid;place-items:center;color:#fff;font-weight:700">${icon('image', 'lg')}<input type="file" accept="image/*" id="cf" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label></div></label>
      <label class="f"><span>Title</span><input class="inp" name="title" maxlength="80" value="${esc(p.title || '')}" placeholder="Sunday morning walk club"></label>
      <label class="f"><span>Category</span></label><div class="chips" id="cat" style="margin-bottom:14px">${chipsHtml(o.plan_categories, p.category || '')}</div>
      <div class="row2"><label class="f"><span>Starts</span><input class="inp" name="starts_at" type="datetime-local" value="${toLocal(p.starts_at)}"></label>
      <label class="f"><span>Ends (optional)</span><input class="inp" name="ends_at" type="datetime-local" value="${toLocal(p.ends_at)}"></label></div>
      <div class="toggle" style="margin-bottom:10px"><div><b>Online plan</b><small>No venue, link shared with guests</small></div><label class="sw"><input type="checkbox" name="online" ${p.online ? 'checked' : ''}><i></i></label></div>
      <div class="row2"><label class="f"><span>Place name</span><input class="inp" name="place" maxlength="100" value="${esc(p.place || '')}" placeholder="Lodhi Garden"></label>
      <label class="f"><span>City</span><input class="inp" name="city" maxlength="60" value="${esc(p.city || S.me.profile.city || '')}"></label></div>
      <label class="f"><span>Exact address or link</span><input class="inp" name="address" maxlength="300" value="${esc(p.address || '')}"><small>Only people who book can see this.</small></label>
      <div class="row2"><label class="f"><span>Price per spot (₹)</span><input class="inp" name="price" type="number" min="0" step="1" value="${p.price ? p.price / 100 : 0}" ${canCharge ? '' : 'disabled'}><small>${canCharge ? '0 = free' : 'Free plans only until you’re an approved host'}</small></label>
      <label class="f"><span>Spots (optional)</span><input class="inp" name="capacity" type="number" min="1" value="${esc(p.capacity || '')}"></label></div>
      ${canCharge ? '' : `<button type="button" class="btn g sm" id="host" style="margin-bottom:14px">${S.me.profile.host_status === 'pending' ? 'Host application pending' : 'Apply to host paid plans'}</button>`}
      <label class="f"><span>Description</span><textarea class="inp" name="description" maxlength="2000" placeholder="What's the plan? Who's it for? What to bring?">${esc(p.description || '')}</textarea></label>
      <button class="btn p block">${id ? 'Save changes' : 'Publish plan'}</button>
    </form>`, { tab: '/app/real' });
  const f = main.querySelector('#f');
  const getCat = chipGroup(main.querySelector('#cat'));
  let coverKey;
  main.querySelector('#cf').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const up = await upload(await shrinkImage(file), 'plan'); coverKey = up.key;
      const cv = main.querySelector('#cv'); let img = cv.querySelector('img');
      if (!img) { img = document.createElement('img'); cv.prepend(img); }
      img.src = up.url;
    } catch (er) { oops(er); }
  };
  const hb = main.querySelector('#host');
  if (hb) hb.onclick = async () => { try { const r = await POST('/api/me/host'); hb.textContent = 'Host application pending'; S.me.profile.host_status = r.host_status; toast('Applied. We’ll let you know.'); } catch (e) { oops(e); } };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = { title: f.title.value.trim(), category: getCat(), description: f.description.value.trim(), place: f.place.value.trim(), city: f.city.value.trim(), address: f.address.value.trim(), online: f.online.checked };
    if (!f.starts_at.value) return showFieldError(f, { message: 'Pick a start time', field: 'starts_at' });
    b.starts_at = new Date(f.starts_at.value).getTime();
    if (f.ends_at.value) b.ends_at = new Date(f.ends_at.value).getTime();
    if (canCharge) b.price = Math.round(+f.price.value * 100) || 0;
    if (f.capacity.value) b.capacity = +f.capacity.value;
    if (coverKey) b.cover_key = coverKey;
    if (!b.category) return toast('Pick a category', true);
    try {
      if (id) { await PATCH('/api/plans/' + id, b); toast('Saved'); go('/app/real/' + id); }
      else { const r = await POST('/api/plans', b); toast('Plan published 🎉'); go('/app/real/' + r.id, { replace: true }); }
    } catch (er) { showFieldError(f, er); }
  };
}

export async function myPlansView() {
  loading('/app/real');
  const [b, h] = await Promise.all([GET('/api/me/bookings'), GET('/api/me/hosting')]);
  const up = b.plans.filter((p) => p.starts_at > Date.now() - 4 * 3600e3 && p.my_booking && p.my_booking.status !== 'cancelled');
  const pastB = b.plans.filter((p) => !up.includes(p));
  page(`
    <div class="phead"><button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button><h1>My plans</h1></div>
    <div class="section"><h3>Going</h3></div><div class="list">${up.map(planCard).join('') || '<p class="mut">Nothing booked yet. <a href="/app/real" style="color:var(--pink)">Find a plan</a></p>'}</div>
    <div class="section"><h3>Hosting</h3><a href="/app/real/new">Host a plan</a></div><div class="list">${h.plans.map(planCard).join('') || '<p class="mut">You haven’t hosted anything yet.</p>'}</div>
    ${pastB.length ? `<div class="section"><h3>Past</h3></div><div class="list">${pastB.map(planCard).join('')}</div>` : ''}`, { tab: '/app/real' });
}
