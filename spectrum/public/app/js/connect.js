// Swipe decks (Unwind: dating/casual, Connect: friends/activity), Likes you, matches, Afterglow, spaces.
import { S, GET, POST, PATCH, esc, icon, avatar, tick, ago, toast, oops, sheet, ask, label, loadOpts, loadMe, houseTag, chipsHtml, chipGroup, go, reportSheet } from './core.js';
import { page, loading, refreshCounts } from './layout.js';
import { hasPlus, lockedHtml } from './plus.js';

const MODE_LABEL = { dating: 'Looking to date', casual: 'Up for something casual', friends: 'Looking for friends', activity: 'Looking for activity partners' };

// Full profile details, used in the "more" sheet and on profile pages.
export function profileBody(p, o) {
  const yrs = p.out_years != null ? (p.out_years === 0 ? 'Out this year' : `Out ${p.out_years} yr${p.out_years > 1 ? 's' : ''}`) : null;
  const facts = [
    p.gender, p.pronouns, p.orientation, yrs,
    p.rel_status && label(o.rel_status, p.rel_status), p.rel_style && label(o.rel_style, p.rel_style),
    p.height_cm && p.height_cm + ' cm', p.zodiac, p.personality, p.job_title && (p.company ? `${p.job_title} at ${p.company}` : p.job_title),
    p.education, p.religion, p.diet, p.drinking && 'Drinks: ' + p.drinking, p.smoking && 'Smokes: ' + p.smoking, p.workout && 'Workout: ' + p.workout,
    p.pets && 'Pets: ' + p.pets, p.kids,
  ].filter(Boolean);
  return `
    ${p.bio ? `<p style="white-space:pre-wrap;margin:12px 0;color:#e4e0ec">${esc(p.bio)}</p>` : ''}
    <div class="details" style="margin:12px 0">${facts.map((f) => `<span class="chip static">${esc(f)}</span>`).join('')}${p.house ? houseTag(p.house) : ''}</div>
    ${(p.looking_for || []).length ? `<p class="mut" style="font-size:13px;margin-top:8px">Here for: ${p.looking_for.map((x) => esc(label(o.looking_for, x))).join(', ')}</p>` : ''}
    ${(p.languages || []).length ? `<p class="mut" style="font-size:13px">Speaks ${p.languages.map(esc).join(', ')}</p>` : ''}
    ${(p.prompts || []).map((pr) => `<div class="prompt"><small>${esc(pr.q)}</small><p>${esc(pr.a)}</p></div>`).join('')}
    ${(p.interests || []).length ? `<div class="section"><h3>Interests</h3></div><div class="details">${p.interests.map((x) => `<span class="chip static">${esc(x)}</span>`).join('')}</div>` : ''}
    ${p.instagram ? `<p style="margin-top:14px"><a href="https://instagram.com/${esc(p.instagram)}" target="_blank" rel="noopener" style="color:var(--pink);font-weight:700">@${esc(p.instagram)}</a></p>` : ''}`;
}

function matchOverlay(person, convId, mode) {
  const ov = document.createElement('div');
  ov.className = 'match-ov';
  const isU = mode === 'dating' || mode === 'casual';
  ov.innerHTML = `<div><div class="pair">${avatar(S.me.profile, 96)}${avatar(person, 96)}</div>
    <h2 class="holo-t">${isU ? "It's a match" : 'Connected'}</h2><p class="mut">You and ${esc(person.name)} ${mode === 'casual' ? 'are both up for it' : isU ? 'like each other' : 'want to hang out'}.</p>
    <div class="acts">${convId ? `<a class="btn p" href="/app/chats/${convId}">Send a message</a>` : ''}<button class="btn g" data-x>Keep going</button></div></div>`;
  ov.addEventListener('click', (e) => { if (e.target.closest('[data-x],a')) ov.remove(); });
  document.body.appendChild(ov);
}

// ---------- the swipe deck ----------
function deck(root, mode) {
  let people = [], idx = 0, busy = false, photoI = 0;
  const o = S.opts;
  root.innerHTML = `<div class="deck-wrap"><div class="deck" id="dk"></div><div class="dacts">
    <button class="da sm" data-a="undo" aria-label="Undo">${icon('undo')}</button>
    <button class="da no" data-a="pass" aria-label="Pass">${icon('x')}</button>
    ${mode === 'dating' ? `<button class="da st" data-a="crush" aria-label="Send a crush (1 a day)">${icon('star')}</button>` : ''}
    <button class="da yes" data-a="like" aria-label="${mode === 'friends' || mode === 'activity' ? 'Connect' : 'Like'}">${icon(mode === 'friends' || mode === 'activity' ? 'hands' : 'heartf')}</button></div></div>`;
  const dk = root.querySelector('#dk');

  const card = (p, back) => {
    const ph = p.photos || [];
    const i = back ? 0 : Math.min(photoI, Math.max(0, ph.length - 1));
    return `<div class="dcard ${back ? 'back' : ''}" ${back ? '' : 'id="top"'}>
      ${ph.length ? `<img class="ph-img" src="${esc(ph[i].url)}" alt="">` : `<div class="noph">${esc((p.name || '?')[0])}</div>`}
      ${p.photos_locked && !back ? `<div class="lockmsg">${icon('lock', 'lg')}<span>Closeted · photos unlock when you match</span></div>` : ''}
      ${ph.length > 1 && !back ? `<div class="bars">${ph.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>` : ''}
      <div class="shade"></div>${back ? '' : '<span class="stamp like">LIKE</span><span class="stamp nope">NOPE</span>'}
      <div class="info"><h2>${esc(p.name)} ${p.age ? `<span>${p.age}</span>` : ''}${tick(p)}</h2>
        <p class="one">${esc(MODE_LABEL[mode])}${p.distance_km != null ? ` · ${p.distance_km} km` : p.city ? ' · ' + esc(p.city) : ''}</p>
        <div class="chips">${[p.orientation, ...(p.interests || []).slice(0, 2)].filter(Boolean).map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div></div>
      ${back ? '' : `<button class="more" data-a="more" aria-label="See full profile">${icon('eye', 'sm')}</button>`}</div>`;
  };
  const draw = () => {
    const p = people[idx], q = people[idx + 1];
    if (!p) {
      dk.innerHTML = `<div class="dcard" style="display:grid;place-items:center;cursor:default"><div class="empty"><div class="big">✨</div><b>You've seen everyone for now</b>New people join every day. Try widening your distance or age range in settings.<br><a class="btn g" href="/app/settings">Discovery settings</a></div></div>`;
      return;
    }
    dk.innerHTML = (q ? card(q, true) : '') + card(p, false);
    bindDrag();
  };
  async function fill() {
    const r = await GET('/api/discover?mode=' + mode + '&limit=20');
    if (r.needs_opt_in) { root.innerHTML = optIn(mode); bindOptIn(root, mode); return false; }
    people = r.people; idx = 0; photoI = 0; draw(); return true;
  }
  async function act(kind, extra = {}) {
    const p = people[idx]; if (!p || busy) return;
    busy = true;
    const top = dk.querySelector('#top');
    const dir = kind === 'pass' ? -1 : 1;
    if (top) { top.style.transition = 'transform .35s ease, opacity .35s'; top.style.transform = `translateX(${dir * 140}%) rotate(${dir * 18}deg)`; top.style.opacity = '0'; }
    try {
      if (kind === 'pass') await POST('/api/passes', { to: p.id, mode });
      else {
        const r = await POST('/api/likes', { to: p.id, mode, ...extra });
        if (r.matched) { matchOverlay(p, r.conv_id, mode); loadMe(); }
        else toast(mode === 'friends' || mode === 'activity' ? `Request sent to ${p.name}` : extra.crush ? `Crush sent to ${p.name} ⭐` : `Like sent to ${p.name}`);
      }
      setTimeout(() => { idx++; photoI = 0; draw(); busy = false; if (idx >= people.length - 2) refill(); }, 250);
    } catch (e) {
      oops(e); busy = false;
      if (top) { top.style.transform = ''; top.style.opacity = '1'; }
    }
  }
  async function refill() {
    try {
      const r = await GET('/api/discover?mode=' + mode + '&limit=20');
      const have = new Set(people.map((x) => x.id));
      const add = r.people.filter((x) => !have.has(x.id));
      if (add.length) { people.push(...add); if (!people[idx + 1] || !people[idx]) draw(); }
    } catch {}
  }
  function bindDrag() {
    const el = dk.querySelector('#top'); if (!el) return;
    let x0 = 0, y0 = 0, dx = 0, drag = false, moved = false;
    const like = el.querySelector('.stamp.like'), nope = el.querySelector('.stamp.nope');
    el.onpointerdown = (e) => { if (e.target.closest('[data-a]')) return; drag = true; moved = false; x0 = e.clientX; y0 = e.clientY; dx = 0; el.setPointerCapture(e.pointerId); el.style.transition = 'none'; };
    el.onpointermove = (e) => {
      if (!drag) return; dx = e.clientX - x0; const dy = e.clientY - y0;
      if (Math.abs(dx) > 6) moved = true;
      el.style.transform = `translate(${dx}px,${dy * 0.2}px) rotate(${dx / 18}deg)`;
      like.style.opacity = Math.max(0, Math.min(1, dx / 90)); nope.style.opacity = Math.max(0, Math.min(1, -dx / 90));
    };
    el.onpointerup = (e) => {
      if (!drag) return; drag = false;
      if (dx > 110) return act('like');
      if (dx < -110) return act('pass');
      el.style.transition = 'transform .25s'; el.style.transform = ''; like.style.opacity = nope.style.opacity = 0;
      if (!moved) { // tap: left/right side flips photos
        const p = people[idx]; const n = (p.photos || []).length; if (n < 2) return;
        const r = el.getBoundingClientRect();
        photoI = e.clientX - r.left > r.width / 2 ? (photoI + 1) % n : (photoI - 1 + n) % n;
        draw();
      }
    };
    el.onpointercancel = () => { drag = false; el.style.transform = ''; };
  }
  root.onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'pass') act('pass');
    if (a === 'like') act('like');
    if (a === 'crush') act('like', { crush: true });
    if (a === 'undo') {
      try { const r = await POST('/api/discover/undo', { mode }); if (r.undone) { toast('Undone'); await fill(); } else toast(r.message || 'Nothing to undo'); } catch (er) { oops(er); }
    }
    if (a === 'more') {
      const p = people[idx];
      sheet(`<div style="display:flex;align-items:center;gap:12px">${avatar(p, 56)}<div><h2 style="padding:0;margin:0">${esc(p.name)}${p.age ? ', ' + p.age : ''}${tick(p)}</h2><p class="mut">${esc(p.city || '')}${p.distance_km != null ? ' · ' + p.distance_km + ' km away' : ''}</p></div></div>
        ${profileBody(p, o)}
        <div class="acts"><button class="btn g" data-x="pass">Pass</button><button class="btn p" data-x="like">${mode === 'friends' || mode === 'activity' ? 'Connect' : 'Like'}</button></div>
        <button class="btn g block" data-x="note" style="margin-top:10px">${mode === 'friends' || mode === 'activity' ? 'Connect with a note' : 'Like with a comment'}</button>
        <button class="btn danger block" data-x="report" style="margin-top:10px">${icon('flag', 'sm')} Report or block</button>`, (box, close) => {
        box.onclick = (ev) => {
          const x = ev.target.closest('[data-x]'); if (!x) return; close();
          if (x.dataset.x === 'pass') act('pass');
          if (x.dataset.x === 'like') act('like');
          if (x.dataset.x === 'report') reportSheet('user', p.id);
          if (x.dataset.x === 'note') sheet(`<h2>Add a note for ${esc(p.name)}</h2><p class="mut" style="margin-bottom:12px">Something from their profile is a great start.</p><textarea class="inp" id="nt" maxlength="200"></textarea><div class="acts"><button class="btn p" id="sn">Send</button></div>`, (b2, c2) => {
            b2.querySelector('#sn').onclick = () => { const v = b2.querySelector('#nt').value.trim(); c2(); act('like', v ? { comment: v } : {}); };
          });
        };
      });
    }
  };
  addEventListener('keydown', onKey);
  function onKey(e) { if (!document.body.contains(dk) || document.querySelector('.scrim')) return removeEventListener('keydown', onKey); if (e.key === 'ArrowLeft') act('pass'); if (e.key === 'ArrowRight') act('like'); }
  dk.innerHTML = '<div class="spin"></div>';
  fill().catch(oops);
  return () => removeEventListener('keydown', onKey);
}

const optIn = (mode) => `<div class="empty"><div class="big">${mode === 'casual' ? '🔥' : '💘'}</div><b>Turn on ${mode === 'casual' ? 'Casual' : 'Dating'}?</b>
  ${mode === 'casual' ? 'Casual is 18+ and opt-in. Only people who also turned it on can see you here.' : 'Add Dating to what you’re here for, and choose who you want to see.'}
  <br><button class="btn p" id="optin">Turn on ${mode === 'casual' ? 'Casual' : 'Dating'}</button></div>`;
function bindOptIn(root, mode) {
  root.querySelector('#optin').onclick = async () => {
    const o = S.opts;
    const cur = S.me.profile;
    sheet(`<h2>Who do you want to see?</h2><div class="chips" id="sm" style="margin:14px 0">${chipsHtml(o.gender, cur.show_me || [])}</div><div class="acts"><button class="btn p" id="ok">Turn on</button></div>`, (box, close) => {
      const get = chipGroup(box.querySelector('#sm'), { multi: true });
      box.querySelector('#ok').onclick = async () => {
        try {
          await PATCH('/api/me/profile', { looking_for: [...new Set([...(cur.looking_for || []), mode])], show_me: get() });
          await loadMe(); close(); unwindView(mode);
        } catch (e) { oops(e); }
      };
    });
  };
}

export async function unwindView(modeArg) {
  loading('/app/unwind');
  await loadOpts();
  let mode = modeArg || (() => { try { return localStorage.getItem('sp_umode'); } catch { return null; } })() || 'dating';
  if (!['dating', 'casual'].includes(mode)) mode = 'dating';
  const [inc, ag] = await Promise.all([GET('/api/likes/incoming?scope=unwind'), GET('/api/afterglow')]);
  const todo = ag.people.filter((x) => !x.review).length;
  const main = page(`
    <div class="phead"><h1>Unwind</h1><a class="iconbtn" href="/app/matches" aria-label="Matches">${icon('chat')}</a><a class="iconbtn" href="/app/settings#discovery" aria-label="Discovery settings">${icon('gear')}</a></div>
    <div class="ubar">
      <a href="/app/likes"><span class="ib" style="background:rgba(255,79,163,.16);color:var(--pink)">${icon('heartf', 'sm')}</span><span class="tx"><b>Likes you</b><small>${inc.people.length ? inc.people.length + ' waiting' : 'None yet'}</small></span>${inc.people.length ? `<span class="badge">${inc.people.length}</span>` : ''}</a>
      <a href="/app/afterglow"><span class="ib" style="background:rgba(255,176,60,.16);color:#ffb03c">${icon('sparkle', 'sm')}</span><span class="tx"><b>Afterglow</b><small>${todo ? todo + ' to review' : 'All reviewed'}</small></span></a>
    </div>
    <div class="seg" role="tablist" style="margin-bottom:12px"><button data-m="dating" aria-selected="${mode === 'dating'}">Dating</button><button data-m="casual" aria-selected="${mode === 'casual'}">Casual</button></div>
    ${mode === 'casual' ? `<div class="note">${icon('shield', 'sm')}<span>Casual is 18+ and opt-in. Say what you want, respect a no.</span></div>` : ''}
    <div id="dk"></div>`, { tab: '/app/unwind' });
  main.querySelector('.seg').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b || b.dataset.m === mode) return; try { localStorage.setItem('sp_umode', b.dataset.m); } catch {} unwindView(b.dataset.m); };
  const off = deck(main.querySelector('#dk'), mode);
  return { unmount: off };
}

export async function connectView() {
  loading('/app/connect');
  await loadOpts();
  let tab = (() => { try { return sessionStorage.getItem('sp_ctab') || 'people'; } catch { return 'people'; } })();
  const main = page(`
    <div class="phead"><h1>Connect</h1><a class="iconbtn" href="/app/matches" aria-label="Connections">${icon('users')}</a></div>
    <div class="tabs" role="tablist"><button data-t="people">People</button><button data-t="requests">Requests</button><button data-t="spaces">Spaces</button><button data-t="support">Counselling</button><button data-t="search">Search</button></div>
    <div id="ct"></div>`, { tab: '/app/connect' });
  let off = null;
  const ct = main.querySelector('#ct');
  async function show(t) {
    tab = t; try { sessionStorage.setItem('sp_ctab', t); } catch {}
    if (off) { off(); off = null; }
    main.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === t)));
    if ((t === 'people' || t === 'requests') && !hasPlus()) {
      ct.innerHTML = lockedHtml(t === 'people' ? 'Meeting new people' : 'Friend requests', 'Find friends and activity partners near you, and accept requests.');
      return;
    }
    if (t === 'people') {
      let m = 'friends';
      ct.innerHTML = `<div class="seg" style="margin-bottom:14px"><button data-m="friends" aria-selected="true">Friends</button><button data-m="activity" aria-selected="false">Activity partners</button></div><div id="dk"></div>`;
      off = deck(ct.querySelector('#dk'), m);
      ct.querySelector('.seg').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b || b.dataset.m === m) return; m = b.dataset.m; ct.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-selected', String(x === b))); if (off) off(); off = deck(ct.querySelector('#dk'), m); };
    }
    if (t === 'requests') { ct.innerHTML = '<div class="spin"></div>'; incomingList(ct, 'connect'); }
    if (t === 'spaces') spacesTab(ct);
    if (t === 'support') {
      ct.innerHTML = `<p class="mut" style="margin-bottom:14px">Queer-affirming counsellors, checked by us. Book under your alias if you're not out.</p>
        <div class="list">${[['personal', '🌱', 'Personal', 'Anxiety, family, coming out'], ['relationship', '💗', 'Relationship', 'Dating, couples, breakups'], ['career', '💼', 'Career', 'Jobs, workplace, growth']].map(([k, e, n, d]) => `<a class="li" href="/app/counselling?kind=${k}"><span style="font-size:26px">${e}</span><div class="tx"><b>${n}</b><small>${d}</small></div>${icon('arrowr', 'sm')}</a>`).join('')}</div>
        <a class="btn g block" href="/app/counselling" style="margin-top:12px">See all counsellors</a>
        <p class="mut" style="font-size:13px;text-align:center;margin-top:16px">In crisis right now? Call Tele-MANAS on 14416, free and 24/7.</p>`;
    }
    if (t === 'search') {
      ct.innerHTML = `<input class="inp" id="sq" placeholder="Search by name or username" autocomplete="off"><div class="list" id="sr" style="margin-top:12px"></div>`;
      let tm; ct.querySelector('#sq').oninput = (e) => {
        clearTimeout(tm); const q = e.target.value.trim();
        if (q.length < 2) { ct.querySelector('#sr').innerHTML = ''; return; }
        tm = setTimeout(async () => {
          try {
            const r = await GET('/api/search/people?q=' + encodeURIComponent(q));
            ct.querySelector('#sr').innerHTML = r.people.map((p) => `<a class="li" href="/app/u/${p.id}">${avatar(p, 44)}<div class="tx"><b>${esc(p.name)}${tick(p)}</b><small>${esc([p.username && '@' + p.username, p.city].filter(Boolean).join(' · '))}</small></div></a>`).join('') || '<p class="mut">No one found.</p>';
          } catch (er) { oops(er); }
        }, 300);
      };
      ct.querySelector('#sq').focus();
    }
  }
  main.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) show(b.dataset.t); };
  show(tab);
  return { unmount: () => off && off() };
}

async function spacesTab(ct) {
  ct.innerHTML = '<div class="spin"></div>';
  const r = await GET('/api/spaces');
  ct.innerHTML = `<button class="btn g block" id="ns" style="margin-bottom:14px">${icon('plus', 'sm')} Start a space</button>
    <div class="list">${r.spaces.map((s) => `<div class="li"><span style="width:46px;height:46px;border-radius:14px;display:grid;place-items:center;font-size:22px;background:${esc(s.color)}22;flex:none">${esc(s.emoji)}</span>
      <div class="tx"><b>${esc(s.name)}</b><small>${esc(s.description || '')}</small><small>${s.members} member${s.members === 1 ? '' : 's'}</small></div>
      ${s.joined ? `<a class="btn g sm" href="/app/chats/${s.conv_id}">Open</a>` : `<button class="btn p sm" data-join="${s.id}">Join</button>`}</div>`).join('')}</div>`;
  ct.onclick = async (e) => {
    const j = e.target.closest('[data-join]');
    if (j) { try { const x = await POST(`/api/spaces/${j.dataset.join}/join`); toast('Joined'); go('/app/chats/' + x.conv_id); } catch (er) { oops(er); } }
    if (e.target.closest('#ns')) {
      sheet(`<h2>Start a space</h2><label class="f"><span>Name</span><input class="inp" id="sn" maxlength="40"></label><label class="f"><span>What's it about?</span><textarea class="inp" id="sd" maxlength="300"></textarea></label>
        <div class="row2"><label class="f"><span>Emoji</span><input class="inp" id="se" maxlength="4" value="💬"></label><label class="f"><span>Colour</span><input class="inp" id="sc" type="color" value="#b69cff" style="padding:6px"></label></div>
        <div class="acts"><button class="btn p" id="sk">Create</button></div>`, (box, close) => {
        box.querySelector('#sk').onclick = async () => {
          try { const x = await POST('/api/spaces', { name: box.querySelector('#sn').value, description: box.querySelector('#sd').value, emoji: box.querySelector('#se').value, color: box.querySelector('#sc').value });
            close(); toast('Space created +5 Glitter'); go('/app/chats/' + x.conv_id); } catch (er) { oops(er); }
        };
      });
    }
  };
}

async function incomingList(root, scope) {
  const r = await GET('/api/likes/incoming?scope=' + scope);
  const o = S.opts;
  const draw = () => {
    root.innerHTML = r.people.length ? `<p class="mut" style="margin-bottom:12px">${scope === 'unwind' ? 'Accept to match and start chatting. Passing is private.' : 'Accept to connect and start chatting.'}</p>
      <div class="list">${r.people.map((p) => `<div class="li" data-id="${p.id}"><a href="/app/u/${p.id}">${avatar(p, 56)}</a>
        <div class="tx"><b>${esc(p.name)}${p.age ? ', ' + p.age : ''}${tick(p)}${p.crush ? ' <span class="pill warn">⭐ Crush</span>' : ''}</b>
          <small>${esc(label(o.looking_for, p.mode))}${p.distance_km != null ? ' · ' + p.distance_km + ' km' : ''}</small>${p.comment ? `<small style="color:#e4e0ec">“${esc(p.comment)}”</small>` : ''}</div>
        <button class="iconbtn" data-no="${p.id}" aria-label="Pass" style="background:var(--s2)">${icon('x', 'sm')}</button><button class="btn p sm" data-yes="${p.id}">Accept</button></div>`).join('')}</div>`
      : `<div class="empty"><div class="big">💌</div><b>No one waiting</b>${scope === 'unwind' ? 'When someone likes you in Dating or Casual, they show up here.' : 'Friend and activity requests show up here.'}</div>`;
  };
  draw();
  root.onclick = async (e) => {
    const y = e.target.closest('[data-yes]'), n = e.target.closest('[data-no]');
    const id = (y || n) && (y || n).dataset[y ? 'yes' : 'no'];
    if (!id) return;
    const p = r.people.find((x) => x.id === id);
    try {
      if (y) { const m = await POST(`/api/likes/incoming/${id}/accept`); matchOverlay(p, m.conv_id, m.mode); }
      else { await POST(`/api/likes/incoming/${id}/decline`); toast("Passed. They won't be told"); }
      r.people = r.people.filter((x) => x.id !== id); draw(); refreshCounts();
    } catch (er) { oops(er); }
  };
}

export async function likesView() {
  loading('/app/unwind'); await loadOpts();
  const main = page(`<div class="phead"><button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button><h1>Likes you</h1></div><div id="l"><div class="spin"></div></div>`, { tab: '/app/unwind' });
  await incomingList(main.querySelector('#l'), 'unwind');
}

export async function matchesView() {
  loading('/app/unwind'); await loadOpts();
  const r = await GET('/api/matches');
  const un = r.matches.filter((m) => m.mode === 'dating' || m.mode === 'casual');
  const cn = r.matches.filter((m) => !un.includes(m));
  const row = (m) => `<a class="li" href="/app/u/${m.person.id}">${avatar(m.person, 50)}<div class="tx"><b>${esc(m.person.name)}${tick(m.person)}</b><small>${esc(label(S.opts.looking_for, m.mode))} · ${ago(m.matched_at)}</small></div>${icon('arrowr', 'sm')}</a>`;
  page(`<div class="phead"><button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button><h1>Your people</h1></div>
    <div class="section"><h3>Matches</h3></div><div class="list">${un.map(row).join('') || '<p class="mut">No matches yet. Keep swiping in Unwind.</p>'}</div>
    <div class="section"><h3>Connections</h3></div><div class="list">${cn.map(row).join('') || '<p class="mut">No connections yet. Try Connect.</p>'}</div>`, { tab: '/app/unwind' });
}

export async function afterglowView() {
  loading('/app/unwind');
  const r = await GET('/api/afterglow');
  const main = page(`<div class="phead"><button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button><h1>Afterglow</h1></div>
    <div class="glit" style="align-items:flex-start"><span style="font-size:28px">✨</span><div class="tx"><b>How did it go?</b><p class="mut" style="font-size:13.5px;margin-top:2px">Rate the people you've met. Reviews are private: they shape your matches and keep Unwind safe.</p></div></div>
    <div class="list" id="al">${r.people.map((x) => `<div class="li"><a href="/app/u/${x.person.id}">${avatar(x.person, 50)}</a><div class="tx"><b>${esc(x.person.name)}</b><small>Matched ${ago(x.matched_at)}</small></div>
      ${x.review ? `<span style="color:var(--gold);text-align:right;font-size:14px">${'★'.repeat(x.review.stars)}<br><small class="dim">Reviewed</small></span>` : `<button class="btn p sm" data-r="${x.person.id}">Review</button>`}</div>`).join('') || '<div class="empty"><div class="big">✨</div><b>Nothing to review yet</b>After you match and meet someone, come back here.</div>'}</div>
    <p class="mut" style="font-size:13px;text-align:center;margin-top:18px">Something felt wrong? Reviews can't replace a report. Use Report on their profile and our safety team will step in.</p>`, { tab: '/app/unwind' });
  main.querySelector('#al').onclick = (e) => {
    const b = e.target.closest('[data-r]'); if (!b) return;
    const x = r.people.find((y) => y.person.id === b.dataset.r);
    sheet(`<div style="text-align:center">${avatar(x.person, 64)}</div><h2 style="text-align:center;padding:0;margin-top:10px">How was it with ${esc(x.person.name)}?</h2>
      <div id="st" style="display:flex;justify-content:center;gap:6px;margin:14px 0">${[1, 2, 3, 4, 5].map((n) => `<button data-s="${n}" style="font-size:36px;color:var(--s3)" aria-label="${n} stars">★</button>`).join('')}</div>
      <div class="chips" id="tg" style="justify-content:center">${chipsHtml(r.tags)}</div>
      <textarea class="inp" id="nt" maxlength="300" placeholder="Private note (only you see this)" style="margin-top:12px;min-height:70px"></textarea>
      <div class="acts"><button class="btn p" id="go">Submit review</button></div>`, (box, close) => {
      let stars = 0;
      box.querySelector('#st').onclick = (e2) => { const s = e2.target.closest('[data-s]'); if (!s) return; stars = +s.dataset.s; box.querySelectorAll('#st button').forEach((y, i) => (y.style.color = i < stars ? 'var(--gold)' : 'var(--s3)')); };
      const tags = chipGroup(box.querySelector('#tg'), { multi: true });
      box.querySelector('#go').onclick = async () => {
        if (!stars) return toast('Tap the stars first');
        try { const res = await POST('/api/afterglow', { user_id: x.person.id, stars, tags: tags(), note: box.querySelector('#nt').value }); close(); toast(`Thanks. Review saved${res.earned ? ' +' + res.earned + ' Glitter' : ''} ✨`); afterglowView(); } catch (er) { oops(er); }
      };
    });
  };
}
