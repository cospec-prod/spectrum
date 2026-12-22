// Spectrum Plus: the lock screen for paid features, and the plans page.
import { S, GET, POST, esc, icon, toast, oops, go, loadMe } from './core.js';
import { page, loading } from './layout.js';
import { payWith } from './real.js';

export const hasPlus = () => !!(S.me && S.me.plus && S.me.plus.active);

const PERKS = [
  ['flame', 'Unwind', 'Dating and casual, with swipes, crushes and Likes you'],
  ['hands', 'Meet new people', 'Find friends and activity partners in Connect'],
  ['ticket', 'Real', 'Book and host plans, meetups and events'],
  ['star', 'Afterglow', 'Review the people you met'],
];

const perksHtml = () => `<div class="perks">${PERKS.map(([i, b, s]) =>
  `<div class="perk"><span class="pi">${icon(i)}</span><div class="tx"><b>${b}</b><small class="one">${s}</small></div></div>`).join('')}</div>`;

// Shown in place of a paid page. `what` is the feature name, e.g. "Unwind".
export function lockedHtml(what, line) {
  return `<div class="lockcard">
      <div class="lk">${icon('lock', 'lg')}</div>
      <h2>${esc(what)} is part of <span class="holo-t">Spectrum Plus</span></h2>
      <p class="mut">${esc(line)}</p>
      <a class="btn p block" href="/app/plus?next=${encodeURIComponent(location.pathname)}">See plans · from ₹250/month</a>
      ${perksHtml()}
    </div>`;
}

export function lockedPage(tab, what, line) {
  page(`<div class="phead"><h1>${esc(what)}</h1></div>${lockedHtml(what, line)}`, { tab });
}

// Wraps a route so it shows the lock screen without Plus.
export const needsPlus = (fn, tab, what, line) => async (...a) => {
  if (!hasPlus()) { await loadMe(); }
  if (!hasPlus()) return lockedPage(tab, what, line);
  return fn(...a);
};

const fmtDate = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export async function plusView() {
  loading('/app/plus');
  const next = new URLSearchParams(location.search).get('next');
  let info;
  try { info = await GET('/api/plus'); } catch (e) { oops(e); return; }
  let pick = 'year';
  const main = page(`
    <div class="phead"><button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button><h1>Spectrum Plus</h1></div>
    <div class="plushero">
      <div class="crown">${icon('crown', 'lg')}</div>
      <h2>Go beyond the feed</h2>
      <p class="mut">Home, Reel, chats and Spaces stay free. Plus opens up dating, meeting new people and real-life plans.</p>
    </div>
    ${info.active ? `<div class="note good">${icon('check', 'sm')}<span>${info.admin && !info.until ? 'Plus is on for admins' : 'Plus is on until ' + fmtDate(info.until)}</span></div>` : ''}
    <div class="why">
      <p>You pay for one reason: so that from here on, you get only</p>
      <div class="whyl"><span>${icon('check', 'sm')}Real identity</span><span>${icon('check', 'sm')}Real profile</span><span>${icon('check', 'sm')}Genuine &amp; Trustworthy tag</span></div>
    </div>
    ${perksHtml()}
    <h3 style="margin:22px 0 10px">${info.active ? 'Add more time' : 'Choose a plan'}</h3>
    <div class="plans" role="radiogroup">${info.plans.map((p) => `
      <button class="plan" role="radio" data-p="${p.id}" aria-checked="${p.id === pick}">
        ${p.best ? '<span class="best">Best value</span>' : ''}
        <b class="pl">${esc(p.label)}</b>
        <span class="pr">₹${(p.amount / 100).toLocaleString('en-IN')}</span>
        <small class="mut one">₹${p.per_month}/month${p.save ? ' · save ' + p.save : ''}</small>
      </button>`).join('')}</div>
    <button class="btn p block" id="buy" style="margin-top:16px"></button>
    <p class="mut" style="font-size:12px;text-align:center;margin-top:10px">One-time payment through Razorpay (UPI, cards, netbanking). It doesn't renew by itself.</p>`, { tab: '/app/plus' });

  const btn = main.querySelector('#buy');
  const label = () => {
    const p = info.plans.find((x) => x.id === pick);
    btn.textContent = `Pay ₹${(p.amount / 100).toLocaleString('en-IN')} for ${p.label}`;
  };
  label();
  main.querySelector('.plans').onclick = (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    pick = b.dataset.p;
    main.querySelectorAll('.plan').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    label();
  };
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const r = await POST('/api/plus/checkout', { plan: pick });
      const p = info.plans.find((x) => x.id === pick);
      await payWith(r.razorpay, 'Spectrum Plus · ' + p.label);
      await loadMe();
      toast('Welcome to Spectrum Plus ✨');
      go(next && next.startsWith('/app') ? next : '/app/unwind', { replace: true });
    } catch (e) {
      if (e && e.message === 'Payment cancelled') toast('Payment cancelled');
      else oops(e);
    } finally { btn.disabled = false; }
  };
}
