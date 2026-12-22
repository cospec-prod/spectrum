// Profiles, your profile, edit profile, settings, notifications, counselling.
import { S, GET, POST, PATCH, PUT, DEL, upload, shrinkImage, esc, icon, avatar, tick, ago, when, rupees, toast, oops, sheet, ask, reportSheet, go, loadMe, loadOpts, label, chipsHtml, chipGroup, showFieldError, locate, HOUSES, houseTag } from './core.js';
import { page, loading, refreshCounts } from './layout.js';
import { profileBody } from './connect.js';
import { postHtml, bindPosts } from './home.js';
import { payWith } from './real.js';
import { pronounPick, pronounCustom } from './auth.js';

const back = `<button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button>`;

export async function userView(id) {
  if (S.me && id === S.me.account.id) return meView();
  loading('');
  const o = await loadOpts();
  let p;
  try { p = await GET('/api/users/' + id); } catch { page(`<div class="empty"><div class="big">🫥</div><b>Profile not available</b><a class="btn g" href="/app">Back home</a></div>`); return; }
  const main = page(`
    <div class="phead">${back}<h1 class="one" style="font-size:22px">${esc(p.username ? '@' + p.username : p.name)}</h1><button class="iconbtn" id="mo" aria-label="More">${icon('more')}</button></div>
    <div class="prof-photos">${p.photos.length ? p.photos.map((x) => `<img src="${esc(x.url)}" alt="">`).join('') : p.photos_locked ? `<div class="locked">${icon('lock', 'lg')}<br>Closeted. Photos unlock when you match.</div>` : ''}</div>
    <div class="prof-head"><div style="flex:1;min-width:0"><h1>${esc(p.name)}${p.age ? `<span style="font-weight:600">, ${p.age}</span>` : ''}${tick(p)}</h1>
      <p class="mut one">${esc([p.city, p.distance_km != null ? p.distance_km + ' km away' : null, p.level].filter(Boolean).join(' · '))}</p></div></div>
    <div class="stats"><div><b>${p.posts}</b><small>Posts</small></div><div><b>${p.followers}</b><small>Followers</small></div><div><b>${p.following}</b><small>Following</small></div></div>
    <div style="display:flex;gap:8px"><button class="btn ${p.i_follow ? 'g' : 'p'}" id="fo" style="flex:1">${p.i_follow ? 'Following' : 'Follow'}</button>${p.matched ? '<button class="btn g" id="msg" style="flex:1">Message</button>' : ''}</div>
    ${profileBody(p, o)}
    <div class="section"><h3>Posts</h3></div><div id="ps"><div class="spin"></div></div>`);
  main.querySelector('#fo').onclick = async (e) => {
    try { const r = p.i_follow ? await DEL('/api/follows/' + id) : await POST('/api/follows/' + id); p.i_follow = r.following; e.target.className = 'btn ' + (p.i_follow ? 'g' : 'p'); e.target.textContent = p.i_follow ? 'Following' : 'Follow'; } catch (er) { oops(er); }
  };
  const mb = main.querySelector('#msg');
  if (mb) mb.onclick = async () => {
    const r = await GET('/api/conversations');
    const c = r.conversations.find((x) => x.kind === 'dm' && x.with && x.with.id === id);
    if (c) go('/app/chats/' + c.id); else toast('Chat not found', true);
  };
  main.querySelector('#mo').onclick = () => sheet(`<div class="menu"><button data-m="share">${icon('send')} Copy profile link</button><button data-m="block" class="red">${icon('ban')} Block ${esc(p.name)}</button><button data-m="report" class="red">${icon('flag')} Report</button></div>`, (box, close) => {
    box.onclick = async (e) => {
      const m = e.target.closest('[data-m]'); if (!m) return; close();
      if (m.dataset.m === 'share') { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch {} }
      if (m.dataset.m === 'block' && (await ask(`Block ${p.name}?`, "They won't see you anywhere. Any match or chat ends.", 'Block', true))) { try { await POST('/api/blocks/' + id); toast('Blocked'); go('/app'); } catch (er) { oops(er); } }
      if (m.dataset.m === 'report') reportSheet('user', id);
    };
  });
  try {
    const r = await GET(`/api/users/${id}/posts`);
    const ps = main.querySelector('#ps');
    ps.innerHTML = r.posts.map(postHtml).join('') || '<p class="mut">No posts yet.</p>';
    bindPosts(ps, r.posts);
  } catch (e) { oops(e); }
}

export async function meView() {
  loading('/app/me');
  await loadMe();
  const o = await loadOpts();
  const me = S.me, p = me.profile, lv = me.level;
  const pct = lv.next ? Math.round(((p.glitter - lv.at) / (lv.next.at - lv.at)) * 100) : 100;
  const main = page(`
    <div class="phead"><h1>You</h1><a class="iconbtn" href="/app/settings" aria-label="Settings">${icon('gear')}</a></div>
    <div class="prof-head" style="margin-top:0">${avatar(p, 84)}<div style="flex:1;min-width:0"><h1>${esc(p.name)}${p.age ? `<span style="font-weight:600">, ${p.age}</span>` : ''}${tick(p)}</h1>
      <p class="mut one">${esc([p.username && '@' + p.username, p.city].filter(Boolean).join(' · '))}</p>
      ${p.visibility === 'closeted' ? `<span class="pill warn" style="margin-top:6px">${icon('lock', 'sm')} Closeted as “${esc(p.alias)}”</span>` : ''}</div></div>
    <div style="display:flex;gap:8px;margin-bottom:16px"><a class="btn p" href="/app/me/edit" style="flex:1">${icon('edit', 'sm')} Edit profile</a><a class="btn g" href="/app/u/${p.id}" style="flex:1">${icon('eye', 'sm')} Preview</a></div>
    <div class="glit"><span class="n holo-t">${p.glitter}</span><div class="tx"><b>${esc(lv.name)}</b> <span class="mut" style="font-size:13px">· Glitter</span><div class="bar"><i style="width:${pct}%"></i></div>
      <small class="mut one" style="display:block;margin-top:4px">${lv.next ? `${lv.next.need} more to ${esc(lv.next.name)}` : 'Top level'}</small></div><button class="btn g sm" id="gh">History</button></div>
    ${me.completeness < 100 ? `<a class="note" href="/app/me/edit"><span>Profile ${me.completeness}% complete</span><b style="color:var(--pink)">Finish</b></a>` : ''}
    ${!p.verified ? `<div class="li" style="margin-bottom:8px">${icon('shield')}<div class="tx"><b>${p.verify_status === 'pending' ? 'Verification pending' : 'Get verified'}</b><small>${p.verify_status === 'pending' ? 'We’re checking your selfie' : 'A quick selfie adds a blue tick. +25 Glitter'}</small></div>${p.verify_status === 'pending' ? '' : '<label class="btn g sm attach">Take selfie<input type="file" accept="image/*" capture="user" id="sf"></label>'}</div>` : ''}
    <div class="list">
      <a class="li" href="/app/plus">${icon('crown')}<div class="tx"><b>Spectrum Plus</b><small class="one">${me.plus && me.plus.active ? (me.plus.until ? 'On until ' + new Date(me.plus.until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'On') : 'Unlock Unwind, Real and meeting new people'}</small></div>${icon('arrowr', 'sm')}</a>
      <a class="li" href="/app/real/mine">${icon('ticket')}<div class="tx"><b>My plans</b><small>Bookings and plans you host</small></div>${icon('arrowr', 'sm')}</a>
      <a class="li" href="/app/matches">${icon('users')}<div class="tx"><b>Your people</b><small>Matches and connections</small></div>${icon('arrowr', 'sm')}</a>
      <a class="li" href="/app/counselling">${icon('heart')}<div class="tx"><b>Counselling</b><small>Book or see your sessions</small></div>${icon('arrowr', 'sm')}</a>
      <a class="li" href="/app/settings">${icon('gear')}<div class="tx"><b>Settings and privacy</b><small>Account, discovery, hide from contacts, blocked</small></div>${icon('arrowr', 'sm')}</a>
      ${me.account.role === 'admin' ? `<a class="li" href="/app/admin">${icon('shield')}<div class="tx"><b>Admin</b><small>Reports, verifications, hosts</small></div>${icon('arrowr', 'sm')}</a>` : ''}
    </div>
    <div class="section"><h3>Your posts</h3></div><div id="ps"><div class="spin"></div></div>`, { tab: '/app/me' });
  main.querySelector('#gh').onclick = async () => {
    const r = await GET('/api/me/glitter');
    const names = { profile_complete: 'Completed your profile', first_photo: 'Added a photo', verified: 'Got verified', match: 'New match', first_message: 'Started a chat', booking: 'Booked a plan', hosted_plan: 'Hosted a plan', afterglow: 'Afterglow review', post: 'Posted', reel: 'Posted a reel', space_created: 'Started a space', daily: 'Daily check-in' };
    sheet(`<h2>Glitter history</h2><p class="mut" style="margin-bottom:12px">Glitter is earned by taking part. It can't be bought.</p><div class="list">${r.history.map((h) => `<div class="li"><div class="tx"><b>${esc(names[h.reason] || h.reason)}</b><small>${ago(h.created_at)}</small></div><b class="holo-t">+${h.amount}</b></div>`).join('') || '<p class="mut">Nothing yet.</p>'}</div>`);
  };
  const sf = main.querySelector('#sf');
  if (sf) sf.onchange = async () => {
    const f = sf.files[0]; if (!f) return;
    try { const up = await upload(await shrinkImage(f), 'selfie'); await POST('/api/me/verify', { media_key: up.key }); toast('Selfie sent. We’ll verify you soon.'); meView(); } catch (e) { oops(e); }
  };
  const r = await GET(`/api/users/${p.id}/posts`);
  const ps = main.querySelector('#ps');
  ps.innerHTML = r.posts.map(postHtml).join('') || '<p class="mut">You haven’t posted yet. <a href="/app" style="color:var(--pink)">Share something</a></p>';
  bindPosts(ps, r.posts);
}

export async function editView() {
  loading('/app/me');
  await loadMe();
  const o = await loadOpts();
  const p = S.me.profile;
  const year = new Date().getFullYear();
  const sel = (name, list, val, ph = 'Not set') => `<select class="inp" name="${name}"><option value="">${ph}</option>${list.map((x) => { const [k, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(k)}" ${val === k || String(val) === k ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  const main = page(`
    <div class="phead">${back}<h1>Edit profile</h1></div>
    <div class="section" style="margin-top:0"><h3>Photos</h3><span class="mut" style="font-size:13px">Up to 6 · first is your main photo</span></div>
    <div class="photo-grid" id="pg"></div>
    <form id="f" novalidate style="margin-top:22px">
      <div class="section"><h3>Basics</h3></div>
      <label class="f"><span>Name</span><input class="inp" name="name" maxlength="50" value="${esc(p.name)}"></label>
      <label class="f"><span>Username</span><input class="inp" name="username" maxlength="24" value="${esc(p.username || '')}"></label>
      <div class="row2"><label class="f"><span>City</span><input class="inp" name="city" maxlength="60" value="${esc(p.city || '')}"></label><label class="f"><span>Area</span><input class="inp" name="area" maxlength="60" value="${esc(p.area || '')}"></label></div>
      <button type="button" class="btn g sm" id="loc" style="margin-bottom:14px">${icon('locate', 'sm')} Update my location</button>
      <label class="f"><span>Bio</span><textarea class="inp" name="bio" maxlength="500">${esc(p.bio || '')}</textarea></label>
      <div class="section"><h3>Identity</h3></div>
      <label class="f"><span>Gender</span></label><div class="chips" data-g="gender" style="margin-bottom:10px">${chipsHtml(o.gender, p.gender)}</div>
      <label class="f ${p.gender === 'Other' ? '' : 'hide'}" id="gc"><span>In your words</span><input class="inp" name="gender_custom" maxlength="40" value="${esc(p.gender_custom || '')}"></label>
      <label class="f"><span>Pronouns</span></label><div class="chips" data-g="pronouns" style="margin-bottom:14px">${chipsHtml(o.pronouns, pronounPick(o, p.pronouns))}</div>
      <label class="f ${pronounPick(o, p.pronouns) === 'Other' ? '' : 'hide'}" id="pc"><span>Pronouns, in your words</span><input class="inp" name="pronouns_custom" maxlength="30" value="${esc(pronounCustom(o, p.pronouns))}"></label>
      <label class="f"><span>Orientation</span></label><div class="chips" data-g="orientation" style="margin-bottom:14px">${chipsHtml(o.orientation, p.orientation)}</div>
      <div class="row2"><label class="f"><span>Known since</span>${sel('out_since', Array.from({ length: 60 }, (_, i) => String(year - i)), p.out_since ? String(p.out_since) : '')}</label>
      <label class="f"><span>Out to</span>${sel('out_to', o.out_to, p.out_to)}</label></div>
      <div class="section"><h3>Relationships</h3></div>
      <div class="row2"><label class="f"><span>Status</span>${sel('rel_status', o.rel_status, p.rel_status)}</label><label class="f"><span>Style</span>${sel('rel_style', o.rel_style, p.rel_style)}</label></div>
      <label class="f"><span>Here for</span></label><div class="chips" data-g="looking_for" style="margin-bottom:14px">${chipsHtml(o.looking_for, p.looking_for)}</div>
      <div class="section"><h3>Prompts</h3></div>
      ${[0, 1, 2].map((i) => { const pr = (p.prompts || [])[i] || {}; return `<div class="prompt-box">${sel('pq' + i, o.prompts, pr.q, 'Pick a prompt')}<input class="inp" name="pa${i}" maxlength="200" placeholder="Your answer" style="margin-top:8px" value="${esc(pr.a || '')}"></div>`; }).join('')}
      <label class="f" style="margin-top:8px"><span>Interests</span><input class="inp" name="interests" value="${esc((p.interests || []).join(', '))}"><small>Comma separated, up to 15</small></label>
      <label class="f"><span>House</span></label><div class="chips" data-g="house" style="margin-bottom:14px">${o.house.map(([k, l]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${p.house === k}">${HOUSES[k][2]} ${esc(l)}</button>`).join('')}</div>
      <div class="section"><h3>More about you</h3></div>
      <div class="row2"><label class="f"><span>Height (cm)</span><input class="inp" name="height_cm" type="number" min="120" max="230" value="${esc(p.height_cm || '')}"></label><label class="f"><span>Zodiac</span>${sel('zodiac', o.zodiac, p.zodiac)}</label></div>
      <label class="f"><span>Languages</span></label><div class="chips" data-g="languages" style="margin-bottom:14px">${chipsHtml(o.languages, p.languages)}</div>
      <div class="row2"><label class="f"><span>Job title</span><input class="inp" name="job_title" maxlength="60" value="${esc(p.job_title || '')}"></label><label class="f"><span>Company</span><input class="inp" name="company" maxlength="60" value="${esc(p.company || '')}"></label></div>
      <div class="row2"><label class="f"><span>Education</span>${sel('education', o.education, p.education)}</label><label class="f"><span>Religion</span>${sel('religion', o.religion, p.religion)}</label></div>
      <div class="row2"><label class="f"><span>Diet</span>${sel('diet', o.diet, p.diet)}</label><label class="f"><span>Drinking</span>${sel('drinking', o.drinking, p.drinking)}</label></div>
      <div class="row2"><label class="f"><span>Smoking</span>${sel('smoking', o.smoking, p.smoking)}</label><label class="f"><span>Workout</span>${sel('workout', o.workout, p.workout)}</label></div>
      <div class="row2"><label class="f"><span>Pets</span>${sel('pets', o.pets, p.pets)}</label><label class="f"><span>Kids</span>${sel('kids', o.kids, p.kids)}</label></div>
      <div class="row2"><label class="f"><span>Personality</span>${sel('personality', o.personality, p.personality)}</label><label class="f"><span>Instagram</span><input class="inp" name="instagram" value="${esc(p.instagram ? '@' + p.instagram : '')}"></label></div>
      <button class="btn p block" style="margin-top:10px">Save profile</button>
    </form>`, { tab: '/app/me' });

  // photos
  let photos = p.photos.slice();
  const pg = main.querySelector('#pg');
  const drawPhotos = () => {
    pg.innerHTML = Array.from({ length: 6 }, (_, i) => photos[i]
      ? `<div class="ph"><img src="${esc(photos[i].url)}" alt=""><span class="n">${i + 1}</span><div class="tools"><button data-l="${i}" aria-label="Move earlier" ${i ? '' : 'disabled'}>${icon('arrowl', 'sm')}</button><button data-d="${photos[i].id}" aria-label="Delete">${icon('trash', 'sm')}</button></div></div>`
      : `<div class="ph"><label class="add">${icon('plus', 'lg')}<input type="file" accept="image/*" ${i === photos.length ? '' : 'disabled'} aria-label="Add photo"></label></div>`).join('');
  };
  drawPhotos();
  pg.addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    e.target.closest('.ph').innerHTML = '<div class="spin" style="position:absolute;inset:0;margin:auto"></div>';
    try { const up = await upload(await shrinkImage(f), 'photo'); photos.push(await POST('/api/me/photos', { media_key: up.key })); } catch (er) { oops(er); }
    drawPhotos(); loadMe();
  });
  pg.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-d]'), l = e.target.closest('[data-l]');
    try {
      if (d && (await ask('Delete this photo?', '', 'Delete', true))) { await DEL('/api/me/photos/' + d.dataset.d); photos = photos.filter((x) => x.id !== d.dataset.d); drawPhotos(); }
      if (l) { const i = +l.dataset.l; [photos[i - 1], photos[i]] = [photos[i], photos[i - 1]]; drawPhotos(); await PUT('/api/me/photos/order', { ids: photos.map((x) => x.id) }); }
      loadMe();
    } catch (er) { oops(er); }
  });

  const f = main.querySelector('#f');
  const g = {};
  for (const k of ['gender', 'pronouns', 'orientation', 'house']) g[k] = chipGroup(f.querySelector(`[data-g=${k}]`), { onChange: () => { if (k === 'gender') f.querySelector('#gc').classList.toggle('hide', g.gender() !== 'Other'); if (k === 'pronouns') f.querySelector('#pc').classList.toggle('hide', g.pronouns() !== 'Other'); } });
  g.looking_for = chipGroup(f.querySelector('[data-g=looking_for]'), { multi: true });
  g.languages = chipGroup(f.querySelector('[data-g=languages]'), { multi: true, max: 8 });
  let loc = null;
  main.querySelector('#loc').onclick = async (e) => { try { loc = await locate(); e.currentTarget.textContent = 'Location updated ✓'; } catch (er) { oops(er); } };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = (n) => f[n].value.trim();
    const body = {
      name: v('name'), username: v('username') || null, city: v('city') || null, area: v('area') || null, bio: v('bio') || null,
      gender: g.gender(), gender_custom: v('gender_custom') || null, pronouns: g.pronouns() === 'Other' ? (v('pronouns_custom') || 'Other') : g.pronouns(), orientation: g.orientation(),
      out_since: v('out_since') ? +v('out_since') : null, out_to: v('out_to') || null,
      rel_status: v('rel_status') || null, rel_style: v('rel_style') || null, looking_for: g.looking_for(),
      prompts: [0, 1, 2].map((i) => ({ q: v('pq' + i), a: v('pa' + i) })).filter((x) => x.q && x.a),
      interests: v('interests') ? v('interests').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 15) : [],
      house: g.house(), height_cm: v('height_cm') ? +v('height_cm') : null, zodiac: v('zodiac') || null, languages: g.languages(),
      job_title: v('job_title') || null, company: v('company') || null, education: v('education') || null, religion: v('religion') || null,
      diet: v('diet') || null, drinking: v('drinking') || null, smoking: v('smoking') || null, workout: v('workout') || null,
      pets: v('pets') || null, kids: v('kids') || null, personality: v('personality') || null, instagram: v('instagram') || null,
      ...(loc || {}),
    };
    if (!body.looking_for.length) return toast('Pick at least one thing you’re here for', true);
    try { await PATCH('/api/me/profile', body); await loadMe(); toast('Profile saved'); go('/app/me'); } catch (er) { showFieldError(f, er); }
  };
}

export async function settingsView() {
  loading('/app/me');
  await loadMe();
  const o = await loadOpts();
  const me = S.me, p = me.profile;
  const tg = (name, t, s, on) => `<div class="toggle"><div><b>${t}</b><small>${s}</small></div><label class="sw"><input type="checkbox" data-t="${name}" ${on ? 'checked' : ''}><i></i></label></div>`;
  const main = page(`
    <div class="phead">${back}<h1>Settings</h1></div>
    <div class="section" style="margin-top:0"><h3>Privacy</h3></div>
    <div class="card">
      <div class="toggle"><div><b>Closeted mode</b><small>${p.visibility === 'closeted' ? `Showing as “${esc(p.alias)}”. Photos hidden until you match.` : 'Use an alias and hide your photos until you match'}</small></div><label class="sw"><input type="checkbox" id="cl" ${p.visibility === 'closeted' ? 'checked' : ''}><i></i></label></div>
      ${tg('show_distance', 'Show distance', 'Let people see roughly how far away you are', p.show_distance)}
      ${tg('show_age', 'Show age', 'Show your age on your profile', p.show_age)}
      ${tg('incognito', 'Incognito in Unwind', 'Only people you like can see you', p.incognito)}
      <div class="toggle" style="border:0"><div><b>Hide from my contacts</b><small>${p.hide_contacts ? 'On. People in your contacts can’t see you, and you can’t see them.' : 'Upload your contacts (.vcf) or paste numbers'}</small></div><button class="btn g sm" id="hc">${p.hide_contacts ? 'Manage' : 'Set up'}</button></div>
    </div>
    <div class="section" id="discovery"><h3>Discovery</h3></div>
    <div class="card">
      <label class="f"><span>Show me in Unwind</span></label><div class="chips" id="sm" style="margin-bottom:14px">${chipsHtml(o.gender, p.show_me || [])}</div>
      <div class="row2"><label class="f"><span>Age from</span><input class="inp" id="a1" type="number" min="18" max="99" value="${p.age_min}"></label><label class="f"><span>to</span><input class="inp" id="a2" type="number" min="18" max="99" value="${p.age_max}"></label></div>
      <label class="f"><span>Distance</span><select class="inp" id="km">${[[5, '5 km'], [10, '10 km'], [25, '25 km'], [50, '50 km'], [100, '100 km'], [500, '500 km'], [5000, 'Anywhere']].map(([k, l]) => `<option value="${k}" ${p.max_km === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn p block" id="sd">Save discovery</button>
    </div>
    <div class="section"><h3>Account</h3></div>
    <div class="list">
      <button class="li" id="acc">${icon('users')}<div class="tx"><b>Email and mobile</b><small>${esc([me.account.email, me.account.phone].filter(Boolean).join(' · '))}</small></div>${icon('arrowr', 'sm')}</button>
      <button class="li" id="pw">${icon('lock')}<div class="tx"><b>Change password</b><small>Logs out your other devices</small></div>${icon('arrowr', 'sm')}</button>
      <button class="li" id="bl">${icon('ban')}<div class="tx"><b>Blocked people</b><small>See and unblock</small></div>${icon('arrowr', 'sm')}</button>
      <button class="li" id="lo">${icon('out')}<div class="tx"><b>Log out</b></div></button>
      <button class="li" id="la">${icon('out')}<div class="tx"><b>Log out of all devices</b></div></button>
      <button class="li" id="dl" style="color:#ff8c9a">${icon('trash')}<div class="tx"><b>Delete account</b><small>Removes your profile, photos, chats and posts</small></div></button>
    </div>
    <p class="mut" style="text-align:center;font-size:12.5px;margin-top:24px">Spectrum by Cospec Pvt Ltd</p>`, { tab: '/app/me' });

  const save = async (b, msg = 'Saved') => { try { await PATCH('/api/me/profile', b); await loadMe(); toast(msg); } catch (e) { oops(e); } };
  main.querySelectorAll('[data-t]').forEach((x) => x.onchange = () => save({ [x.dataset.t]: x.checked }));
  main.querySelector('#cl').onchange = (e) => {
    if (!e.target.checked) return save({ visibility: 'out' }, 'You’re out. Your name and photos show again.');
    e.target.checked = false;
    sheet(`<h2>Turn on closeted mode</h2><p class="mut" style="margin-bottom:12px">People see this alias instead of your name. Photos, area, job and Instagram stay hidden until you match.</p>
      <label class="f"><span>Alias</span><input class="inp" id="al" maxlength="30" value="${esc(p.alias || '')}"></label><div class="acts"><button class="btn p" id="ok">Turn on</button></div>`, (box, close) => {
      box.querySelector('#ok').onclick = async () => { const a = box.querySelector('#al').value.trim(); if (!a) return toast('Add an alias', true); close(); await save({ visibility: 'closeted', alias: a }, 'Closeted mode on'); settingsView(); };
    });
  };
  const getSm = chipGroup(main.querySelector('#sm'), { multi: true });
  main.querySelector('#sd').onclick = () => save({ show_me: getSm(), age_min: +main.querySelector('#a1').value, age_max: +main.querySelector('#a2').value, max_km: +main.querySelector('#km').value });
  if (location.hash === '#discovery') main.querySelector('#discovery').scrollIntoView();

  main.querySelector('#hc').onclick = () => sheet(`<h2>Hide from contacts</h2>
    <p class="mut" style="margin-bottom:14px">Export contacts from your phone as a .vcf file and upload it, or paste numbers. Only scrambled versions of the numbers are stored, never the numbers themselves or names.</p>
    <label class="btn g block attach" style="margin-bottom:10px">Upload contacts (.vcf)<input type="file" accept=".vcf,text/vcard,text/x-vcard" id="vf"></label>
    <label class="f"><span>Or paste numbers</span><textarea class="inp" id="nums" placeholder="One per line"></textarea></label>
    <div class="acts">${p.hide_contacts ? '<button class="btn danger" id="off">Turn off</button>' : ''}<button class="btn p" id="on">Save</button></div>`, (box, close) => {
    const save2 = async (phones) => {
      if (!phones.length) return toast('No numbers found', true);
      try { const r = await PUT('/api/me/contacts', { phones }); close(); await loadMe(); toast(`Hidden from ${r.saved} contacts`); settingsView(); } catch (e) { oops(e); }
    };
    box.querySelector('#vf').onchange = async (e) => {
      const txt = await e.target.files[0].text();
      save2([...txt.matchAll(/^TEL[^:]*:(.+)$/gim)].map((m) => m[1].trim()));
    };
    box.querySelector('#on').onclick = () => save2(box.querySelector('#nums').value.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean));
    const off = box.querySelector('#off');
    if (off) off.onclick = async () => { try { await DEL('/api/me/contacts'); close(); await loadMe(); toast('Turned off'); settingsView(); } catch (e) { oops(e); } };
  });

  main.querySelector('#acc').onclick = () => sheet(`<h2>Email and mobile</h2>
    <label class="f"><span>Email</span><input class="inp" id="em" type="email" value="${esc(me.account.email || '')}"></label>
    <label class="f"><span>Mobile</span><input class="inp" id="ph" inputmode="tel" value="${esc(me.account.phone || '')}"></label>
    <label class="f"><span>Your password</span><input class="inp" id="pw0" type="password" autocomplete="current-password"></label>
    <div class="acts"><button class="btn p" id="ok">Save</button></div>`, (box, close) => {
    box.querySelector('#ok').onclick = async () => {
      try { await PATCH('/api/me/account', { email: box.querySelector('#em').value.trim() || null, phone: box.querySelector('#ph').value.trim() || null, password: box.querySelector('#pw0').value }); close(); await loadMe(); toast('Saved'); settingsView(); } catch (e) { oops(e); }
    };
  });
  main.querySelector('#pw').onclick = () => sheet(`<h2>Change password</h2>
    <label class="f"><span>Current password</span><input class="inp" id="c" type="password" autocomplete="current-password"></label>
    <label class="f"><span>New password</span><input class="inp" id="n" type="password" autocomplete="new-password"><small>8+ characters with a letter and a number</small></label>
    <div class="acts"><button class="btn p" id="ok">Change</button></div>`, (box, close) => {
    box.querySelector('#ok').onclick = async () => { try { await POST('/api/me/password', { current_password: box.querySelector('#c').value, new_password: box.querySelector('#n').value }); close(); toast('Password changed'); } catch (e) { oops(e); } };
  });
  main.querySelector('#bl').onclick = async () => {
    const r = await GET('/api/blocks');
    sheet(`<h2>Blocked people</h2><div class="list" id="bll" style="margin-top:12px">${r.blocked.map((b) => `<div class="li"><div class="tx"><b>${esc(b.name)}</b><small>Blocked ${ago(b.created_at)}</small></div><button class="btn g sm" data-u="${b.id}">Unblock</button></div>`).join('') || '<p class="mut">No one blocked.</p>'}</div>`, (box) => {
      box.querySelector('#bll').onclick = async (e) => { const b = e.target.closest('[data-u]'); if (!b) return; try { await DEL('/api/blocks/' + b.dataset.u); b.closest('.li').remove(); toast('Unblocked'); } catch (er) { oops(er); } };
    });
  };
  main.querySelector('#lo').onclick = async () => { await POST('/api/auth/logout'); S.me = null; location.href = '/'; };
  main.querySelector('#la').onclick = async () => { if (await ask('Log out everywhere?', 'You’ll need to log in again on every device.', 'Log out all')) { await POST('/api/auth/logout-all'); S.me = null; location.href = '/'; } };
  main.querySelector('#dl').onclick = () => sheet(`<h2>Delete your account?</h2><p class="mut" style="margin-bottom:14px">This removes your profile, photos, posts, matches and chats for good. It can't be undone.</p>
    <label class="f"><span>Type your password to confirm</span><input class="inp" id="pw1" type="password" autocomplete="current-password"></label>
    <div class="acts"><button class="btn g" data-close>Keep my account</button><button class="btn danger" id="ok">Delete forever</button></div>`, (box) => {
    box.querySelector('#ok').onclick = async () => { try { await DEL('/api/me', { password: box.querySelector('#pw1').value }); S.me = null; location.href = '/'; } catch (e) { oops(e); } };
  });
}

const NOTE = {
  plus_started: (d) => ['Spectrum Plus is on ✨', d.until ? 'Until ' + new Date(d.until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '', '/app/plus'],
  match: (d) => [d.mode === 'dating' || d.mode === 'casual' ? "It's a match! 💘" : 'New connection 🤝', 'Say hi', d.conv_id ? '/app/chats/' + d.conv_id : '/app/chats'],
  like: (d) => [d.crush ? 'Someone sent you a crush ⭐' : 'Someone likes you', 'See who in Likes you', '/app/likes'],
  request: () => ['New friend request', 'See your requests', '/app/connect'],
  follow: (d) => ['New follower', 'See their profile', '/app/u/' + d.user_id],
  post_like: (d) => ['Someone liked your post', '', '/app/post/' + d.post_id],
  comment: (d) => ['New comment on your post', '', '/app/post/' + d.post_id],
  new_guest: (d) => ['Someone booked your plan 🎉', `${d.qty} spot${d.qty > 1 ? 's' : ''}`, '/app/real/' + d.plan_id],
  guest_cancelled: (d) => ['A guest cancelled', '', '/app/real/' + d.plan_id],
  booking_confirmed: (d) => ['Booking confirmed', "You're going!", '/app/real/' + d.plan_id],
  plan_cancelled: (d) => ['A plan was cancelled', esc(d.title || '') + (d.refund ? ' · refund on its way' : ''), '/app/real/' + d.plan_id],
  verified: () => ["You're verified ✓", '+25 Glitter', '/app/me'],
  verify_rejected: () => ["We couldn't verify your selfie", 'Try again with a clear, well-lit photo', '/app/me'],
  host_approved: () => ['You can host paid plans now', '', '/app/real/new'],
  host_rejected: () => ['Host application not approved', '', '/app/me'],
  session_confirmed: () => ['Counselling session confirmed', '', '/app/counselling'],
};
export async function notificationsView() {
  loading('/app/notifications');
  const r = await GET('/api/notifications');
  page(`<div class="phead"><h1>Notifications</h1></div>
    <div class="list">${r.notifications.map((n) => { const f = NOTE[n.type]; if (!f) return ''; const [t, s, href] = f(n.data);
      return `<a class="li" href="${href}" style="${n.read ? '' : 'box-shadow:inset 0 0 0 1.5px rgba(255,79,163,.5)'}"><div class="tx"><b>${t}</b>${s ? `<small>${s}</small>` : ''}</div><span class="tag">${ago(n.created_at)}</span></a>`; }).join('') ||
      '<div class="empty"><div class="big">🔔</div><b>All quiet</b>Likes, matches and plan updates show up here.</div>'}</div>`, { tab: '/app/notifications' });
  POST('/api/notifications/read').then(refreshCounts).catch(() => {});
}

export async function counsellingView() {
  loading('/app/connect');
  const kind = new URLSearchParams(location.search).get('kind') || '';
  const [r, mine] = await Promise.all([GET('/api/counsellors' + (kind ? '?kind=' + kind : '')), GET('/api/me/counselling')]);
  const main = page(`<div class="phead">${back}<h1>Counselling</h1></div>
    <p class="mut" style="margin-bottom:14px">Queer-affirming counsellors, checked by us. 50-minute private video sessions.</p>
    <div class="chips" style="margin-bottom:16px">${[['', 'All'], ['personal', 'Personal'], ['relationship', 'Relationship'], ['career', 'Career']].map(([k, l]) => `<a class="chip" href="/app/counselling${k ? '?kind=' + k : ''}" aria-pressed="${kind === k}">${l}</a>`).join('')}</div>
    ${mine.sessions.length ? `<div class="section" style="margin-top:0"><h3>Your sessions</h3></div><div class="list" style="margin-bottom:10px">${mine.sessions.map((s) => `<div class="li"><div class="tx"><b>${esc(s.name)}</b><small>${esc(s.slot)} · ${esc(s.role)}</small></div><span class="pill ${s.status === 'confirmed' ? 'ok' : 'warn'}">${s.status === 'confirmed' ? 'Confirmed' : 'Awaiting payment'}</span></div>`).join('')}</div>` : ''}
    <div class="list" id="cl">${r.counsellors.map((c) => `<div class="li"><span style="width:50px;height:50px;border-radius:15px;display:grid;place-items:center;font-size:24px;background:var(--s2);flex:none">${c.kind === 'career' ? '💼' : c.kind === 'relationship' ? '💗' : '🌱'}</span>
      <div class="tx"><b>${esc(c.name)}</b><small>${esc(c.role)}${c.years ? ' · ' + c.years + ' yrs' : ''}</small><small>${esc(c.languages || '')}${c.rating ? ' · ★ ' + c.rating : ''}</small></div><button class="btn p sm" data-c="${c.id}">${rupees(c.price)}</button></div>`).join('') || '<div class="empty"><div class="big">🌱</div><b>Counsellors are joining soon</b>We only list professionals we’ve checked.</div>'}</div>
    <div class="card" style="margin-top:18px;text-align:center"><b>In crisis right now?</b><p class="mut" style="margin-top:4px">Call ${esc(r.crisis_line.name)} on <b style="color:#fff">${esc(r.crisis_line.number)}</b>. ${esc(r.crisis_line.note)}.</p></div>`, { tab: '/app/connect' });
  main.querySelector('#cl').onclick = (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    const c = r.counsellors.find((x) => x.id === b.dataset.c);
    sheet(`<h2>${esc(c.name)}</h2><p class="mut">${esc(c.role)} · ${rupees(c.price)} per session</p>${c.bio ? `<p style="margin-top:10px">${esc(c.bio)}</p>` : ''}
      <label class="f" style="margin-top:16px"><span>Pick a slot</span></label><div class="chips" id="sl">${chipsHtml(c.slots)}</div>
      <label class="f" style="margin-top:14px"><span>Anything they should know? (optional)</span><textarea class="inp" id="nt" maxlength="500"></textarea></label>
      <div class="toggle"><div><b>Book under my alias</b><small>The counsellor sees your alias, not your name</small></div><label class="sw"><input type="checkbox" id="al" checked><i></i></label></div>
      <div class="acts"><button class="btn p" id="go">Pay ${rupees(c.price)}</button></div>`, (box, close) => {
      const slot = chipGroup(box.querySelector('#sl'));
      box.querySelector('#go').onclick = async (ev) => {
        if (!slot()) return toast('Pick a slot', true);
        ev.target.disabled = true;
        try {
          const res = await POST(`/api/counsellors/${c.id}/book`, { slot: slot(), note: box.querySelector('#nt').value, use_alias: box.querySelector('#al').checked });
          close(); await payWith(res.razorpay, 'Counselling with ' + c.name); toast('Session booked'); counsellingView();
        } catch (er) { oops(er); ev.target.disabled = false; }
      };
    });
  };
}
