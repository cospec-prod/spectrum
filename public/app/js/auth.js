// Log in, password reset and the step-by-step sign-up.
import { S, GET, POST, PUT, api, upload, shrinkImage, go, esc, icon, toast, oops, loadMe, loadOpts, chipsHtml, chipGroup, showFieldError, locate, HOUSES, label } from './core.js';
import { refreshCounts } from './layout.js';

// Pronouns: a custom answer is stored as the text itself and shows as "Other".
export const pronounPick = (o, v) => (!v ? null : o.pronouns.includes(v) ? v : 'Other');
export const pronounCustom = (o, v) => (v && !o.pronouns.includes(v) ? v : '');

const frame = (html) => {
  document.getElementById('app').innerHTML = `<div class="auth"><div class="box"><a class="logo" href="/"><b>S</b>SPECTRUM</a>${html}</div></div>`;
  return document.querySelector('.auth .box');
};
async function afterLogin() {
  await loadMe();
  await refreshCounts();
  const next = new URLSearchParams(location.search).get('next');
  go(next && next.startsWith('/app/') ? next : '/app', { replace: true });
}

export function loginView() {
  const box = frame(`
    <h1>Welcome back</h1><p class="sub">Log in with your mobile number or email.</p>
    <form id="f" novalidate>
      <label class="f"><span>Mobile number or email</span><input class="inp" name="login" autocomplete="username" inputmode="email" required></label>
      <label class="f"><span>Password</span><input class="inp" name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn p block" type="submit">Log in</button>
    </form>
    <p class="alt"><a href="/app/forgot">Forgot password?</a></p>
    <p class="alt">New to Spectrum? <a href="/app/signup">Register</a></p>`);
  const f = box.querySelector('#f');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      await POST('/api/auth/login', { login: f.login.value.trim(), password: f.password.value });
      await afterLogin();
    } catch (err) { showFieldError(f, err); btn.disabled = false; }
  };
}

export function forgotView() {
  const box = frame(`
    <h1>Reset your password</h1><p class="sub">We'll send a 6-digit code to your phone or email.</p>
    <form id="f1" novalidate>
      <label class="f"><span>Mobile number or email</span><input class="inp" name="login" required></label>
      <button class="btn p block">Send code</button>
    </form>
    <form id="f2" class="hide" novalidate>
      <label class="f"><span>6-digit code</span><input class="inp" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>
      <label class="f"><span>New password</span><input class="inp" name="password" type="password" autocomplete="new-password"><small>At least 8 characters, with a letter and a number.</small></label>
      <button class="btn p block">Change password</button>
    </form>
    <p class="alt"><a href="/app/login">Back to log in</a></p>`);
  const f1 = box.querySelector('#f1'), f2 = box.querySelector('#f2');
  let login = '';
  f1.onsubmit = async (e) => {
    e.preventDefault();
    try {
      login = f1.login.value.trim();
      const r = await POST('/api/auth/forgot', { login });
      toast(r.message);
      if (r.dev_code) f2.code.value = r.dev_code; // test mode only
      f1.classList.add('hide'); f2.classList.remove('hide'); f2.code.focus();
    } catch (err) { showFieldError(f1, err); }
  };
  f2.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await POST('/api/auth/reset', { login, code: f2.code.value.trim(), password: f2.password.value });
      toast(r.message);
      go('/app/login');
    } catch (err) { showFieldError(f2, err); }
  };
}

// ---------- sign-up ----------
const DRAFT = 'sp_signup';
const saveDraft = (d) => { try { const { password, ...rest } = d; sessionStorage.setItem(DRAFT, JSON.stringify(rest)); } catch {} };
const readDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT)) || {}; } catch { return {}; } };

export async function signupView() {
  const o = await loadOpts();
  const d = { looking_for: ['friends', 'community'], show_me: [], languages: [], interests: [], prompts: [], age_min: 18, age_max: 45, max_km: 50, ...readDraft() };
  let step = 0;
  const year = new Date().getFullYear();
  const maxDob = new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10);
  const sel = (name, list, val, ph = 'Choose') => `<select class="inp" name="${name}"><option value="">${ph}</option>${list.map((x) => {
    const [k, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(k)}" ${val === k ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  const opts = (name, list, val) => list.map(([k, l]) => `<button type="button" class="opt" data-opt="${name}" data-v="${k}" aria-pressed="${val === k}">${esc(l)}</button>`).join('');

  const STEPS = [
    { t: 'Create your account', s: 'Use your mobile number, your email, or both.', html: () => `
      <label class="f"><span>Mobile number</span><input class="inp" name="phone" inputmode="tel" autocomplete="tel" placeholder="98765 43210" value="${esc(d.phone || '')}"></label>
      <label class="f"><span>Email</span><input class="inp" name="email" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(d.email || '')}"><small>Add at least one of these. You'll log in with it.</small></label>
      <label class="f"><span>Password</span><input class="inp" name="password" type="password" autocomplete="new-password" value="${esc(d.password || '')}"><small>At least 8 characters, with a letter and a number.</small></label>`,
      check: async (f) => {
        if (!f.phone && !f.email) throw { message: 'Add a mobile number or an email', field: 'phone' };
        if (!f.password || f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) throw { message: 'Password needs 8+ characters with a letter and a number', field: 'password' };
        const q = new URLSearchParams(); if (f.phone) q.set('phone', f.phone); if (f.email) q.set('email', f.email);
        const r = await GET('/api/auth/check?' + q);
        if (r.phone_free === false) throw { message: 'That number already has an account. Log in instead.', field: 'phone' };
        if (r.email_free === false) throw { message: 'That email already has an account. Log in instead.', field: 'email' };
      } },
    { t: 'The basics', s: 'Only your first name and age show on your profile.', html: () => `
      <label class="f"><span>Your name</span><input class="inp" name="name" autocomplete="given-name" maxlength="50" value="${esc(d.name || '')}"></label>
      <label class="f"><span>Username (optional)</span><input class="inp" name="username" maxlength="24" placeholder="letters, numbers, _ or ." value="${esc(d.username || '')}"></label>
      <label class="f"><span>Date of birth</span><input class="inp" name="dob" type="date" max="${maxDob}" value="${esc(d.dob || '')}"><small>You must be 18 or older. This can't be changed later.</small></label>
      <div class="row2"><label class="f"><span>City</span><input class="inp" name="city" maxlength="60" placeholder="Delhi" value="${esc(d.city || '')}"></label>
      <label class="f"><span>Area (optional)</span><input class="inp" name="area" maxlength="60" placeholder="Hauz Khas" value="${esc(d.area || '')}"></label></div>
      <button type="button" class="btn g sm" id="loc">${icon('locate', 'sm')} ${d.lat ? 'Location added ✓' : 'Use my location for distance'}</button>`,
      mount: (box) => { box.querySelector('#loc').onclick = async (e) => { try { Object.assign(d, await locate()); e.currentTarget.textContent = 'Location added ✓'; } catch (er) { oops(er); } }; },
      check: async (f) => {
        if (!f.name) throw { message: 'Add your name', field: 'name' };
        if (!f.dob) throw { message: 'Add your date of birth', field: 'dob' };
        if (f.dob > maxDob) throw { message: 'You need to be 18 or older to join Spectrum', field: 'dob' };
        if (f.username) { const r = await GET('/api/auth/check?username=' + encodeURIComponent(f.username)); if (!r.username_free) throw { message: 'That username is taken', field: 'username' }; }
      } },
    { t: 'Who you are', s: 'Share as much as you like. You can change this anytime.', html: () => `
      <label class="f"><span>Gender</span></label><div class="chips" data-group="gender">${chipsHtml(o.gender, d.gender)}</div>
      <label class="f ${d.gender === 'Other' ? '' : 'hide'}" id="gc" style="margin-top:10px"><span>Your gender, in your words</span><input class="inp" name="gender_custom" maxlength="40" value="${esc(d.gender_custom || '')}"></label>
      <label class="f" style="margin-top:16px"><span>Pronouns (optional)</span></label><div class="chips" data-group="pronouns">${chipsHtml(o.pronouns, pronounPick(o, d.pronouns))}</div>
      <label class="f ${pronounPick(o, d.pronouns) === 'Other' ? '' : 'hide'}" id="pc" style="margin-top:10px"><span>Your pronouns, in your words</span><input class="inp" name="pronouns_custom" maxlength="30" placeholder="xe/xem" value="${esc(pronounCustom(o, d.pronouns))}"></label>
      <label class="f" style="margin-top:16px"><span>Orientation</span></label><div class="chips" data-group="orientation">${chipsHtml(o.orientation, d.orientation)}</div>
      <label class="f" style="margin-top:16px"><span>Since when have you known? (optional)</span>${sel('out_since', Array.from({ length: 60 }, (_, i) => String(year - i)), d.out_since ? String(d.out_since) : '', 'Year')}<small>Like "out since 2016". We show it as years.</small></label>
      <label class="f"><span>Who are you out to?</span></label>${opts('out_to', o.out_to, d.out_to)}`,
      mount: (box) => {
        box._g = {};
        for (const k of ['gender', 'pronouns', 'orientation']) box._g[k] = chipGroup(box.querySelector(`[data-group=${k}]`), { onChange: () => { if (k === 'gender') box.querySelector('#gc').classList.toggle('hide', box._g.gender() !== 'Other'); if (k === 'pronouns') box.querySelector('#pc').classList.toggle('hide', box._g.pronouns() !== 'Other'); } });
      },
      read: (box, f) => ({ ...f, pronouns_custom: undefined, gender: box._g.gender(), pronouns: box._g.pronouns() === 'Other' ? (f.pronouns_custom || 'Other') : box._g.pronouns(), orientation: box._g.orientation(), out_since: f.out_since ? +f.out_since : null }),
      check: async (f) => { if (!f.gender) throw { message: 'Choose your gender' }; if (!f.orientation) throw { message: 'Choose your orientation' }; } },
    { t: 'Your privacy', s: 'Closeted mode keeps you private until you match.', html: () => `
      ${opts('visibility', o.visibility, d.visibility || 'out')}
      <label class="f ${d.visibility === 'closeted' ? '' : 'hide'}" id="al" style="margin-top:10px"><span>Alias (the name people see)</span><input class="inp" name="alias" maxlength="30" value="${esc(d.alias || '')}"><small>Your real name, photos, area and job stay hidden until you match.</small></label>
      <div class="toggle"><div><b>Hide me from my phone contacts</b><small>Set this up after sign-up in Settings</small></div></div>`,
      mount: (box) => box.addEventListener('click', (e) => { if (e.target.closest('[data-opt=visibility]')) setTimeout(() => box.querySelector('#al').classList.toggle('hide', pick(box, 'visibility') !== 'closeted')); }),
      check: async (f) => { if (f.visibility === 'closeted' && !f.alias) throw { message: 'Add an alias for closeted mode', field: 'alias' }; } },
    { t: 'Love and connection', s: 'This decides what you see in Connect and Unwind.', html: () => `
      <label class="f"><span>Relationship status</span></label><div class="chips" data-group="rel_status">${chipsHtml(o.rel_status, d.rel_status)}</div>
      <label class="f" style="margin-top:16px"><span>Relationship style (optional)</span></label><div class="chips" data-group="rel_style">${chipsHtml(o.rel_style, d.rel_style)}</div>
      <label class="f" style="margin-top:16px"><span>What are you here for?</span><small>Pick as many as you like.</small></label><div class="chips" data-group="looking_for">${chipsHtml(o.looking_for, d.looking_for)}</div>
      <div id="dt" class="${(d.looking_for || []).some((x) => x === 'dating' || x === 'casual') ? '' : 'hide'}" style="margin-top:16px">
        <label class="f"><span>Who do you want to see in Unwind?</span></label><div class="chips" data-group="show_me">${chipsHtml(o.gender, d.show_me)}</div>
        <div class="row2" style="margin-top:14px"><label class="f"><span>Age from</span><input class="inp" name="age_min" type="number" min="18" max="99" value="${d.age_min}"></label><label class="f"><span>to</span><input class="inp" name="age_max" type="number" min="18" max="99" value="${d.age_max}"></label></div>
        <label class="f"><span>Within</span>${sel('max_km', [['5', '5 km'], ['10', '10 km'], ['25', '25 km'], ['50', '50 km'], ['100', '100 km'], ['500', '500 km'], ['5000', 'Anywhere']], String(d.max_km))}</label>
      </div>`,
      mount: (box) => {
        box._g = {};
        box._g.rel_status = chipGroup(box.querySelector('[data-group=rel_status]'));
        box._g.rel_style = chipGroup(box.querySelector('[data-group=rel_style]'));
        box._g.show_me = chipGroup(box.querySelector('[data-group=show_me]'), { multi: true });
        box._g.looking_for = chipGroup(box.querySelector('[data-group=looking_for]'), { multi: true, onChange: () => box.querySelector('#dt').classList.toggle('hide', !box._g.looking_for().some((x) => x === 'dating' || x === 'casual')) });
      },
      read: (box, f) => ({ ...f, rel_status: box._g.rel_status(), rel_style: box._g.rel_style(), looking_for: box._g.looking_for(), show_me: box._g.show_me(), age_min: +f.age_min || 18, age_max: +f.age_max || 60, max_km: +f.max_km || 50 }),
      check: async (f) => {
        if (!f.rel_status) throw { message: 'Choose your relationship status' };
        if (!f.looking_for.length) throw { message: 'Pick at least one thing you’re here for' };
        if (f.age_min > f.age_max) throw { message: 'Minimum age is above maximum age', field: 'age_min' };
      } },
    { t: 'A bit more about you', s: 'All optional. Fill in only what you want to share.', skip: true, html: () => `
      <div class="row2"><label class="f"><span>Height (cm)</span><input class="inp" name="height_cm" type="number" min="120" max="230" value="${esc(d.height_cm || '')}"></label>
      <label class="f"><span>Zodiac</span>${sel('zodiac', o.zodiac, d.zodiac)}</label></div>
      <label class="f"><span>Languages</span></label><div class="chips" data-group="languages" style="margin-bottom:14px">${chipsHtml(o.languages, d.languages)}</div>
      <div class="row2"><label class="f"><span>Job title</span><input class="inp" name="job_title" maxlength="60" value="${esc(d.job_title || '')}"></label>
      <label class="f"><span>Company</span><input class="inp" name="company" maxlength="60" value="${esc(d.company || '')}"></label></div>
      <div class="row2"><label class="f"><span>Education</span>${sel('education', o.education, d.education)}</label>
      <label class="f"><span>Religion</span>${sel('religion', o.religion, d.religion)}</label></div>
      <div class="row2"><label class="f"><span>Diet</span>${sel('diet', o.diet, d.diet)}</label>
      <label class="f"><span>Drinking</span>${sel('drinking', o.drinking, d.drinking)}</label></div>
      <div class="row2"><label class="f"><span>Smoking</span>${sel('smoking', o.smoking, d.smoking)}</label>
      <label class="f"><span>Workout</span>${sel('workout', o.workout, d.workout)}</label></div>
      <div class="row2"><label class="f"><span>Pets</span>${sel('pets', o.pets, d.pets)}</label>
      <label class="f"><span>Kids</span>${sel('kids', o.kids, d.kids)}</label></div>
      <label class="f"><span>Personality type</span>${sel('personality', o.personality, d.personality)}</label>`,
      mount: (box) => { box._g = { languages: chipGroup(box.querySelector('[data-group=languages]'), { multi: true, max: 8 }) }; },
      read: (box, f) => ({ ...f, languages: box._g.languages(), height_cm: f.height_cm ? +f.height_cm : null }) },
    { t: 'Your profile', s: 'All optional. Prompts and interests help people start a chat.', skip: true, html: () => `
      <label class="f"><span>Bio</span><textarea class="inp" name="bio" maxlength="500" placeholder="A line or two about you">${esc(d.bio || '')}</textarea></label>
      <label class="f"><span>Prompts (up to 3)</span></label>
      <div id="pr">${[0, 1, 2].map((i) => { const p = d.prompts[i] || {}; return `<div class="prompt-box">${sel('pq' + i, o.prompts, p.q, 'Pick a prompt')}<input class="inp" name="pa${i}" maxlength="200" placeholder="Your answer" style="margin-top:8px" value="${esc(p.a || '')}"></div>`; }).join('')}</div>
      <label class="f" style="margin-top:6px"><span>Interests</span><input class="inp" name="interests" placeholder="Books, Dance, Trekking, Chai" value="${esc((d.interests || []).join(', '))}"><small>Separate with commas. Up to 15.</small></label>
      <label class="f"><span>Pick your house</span></label>
      <div class="chips" data-group="house" style="margin-bottom:14px">${o.house.map(([k, l]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${d.house === k}">${HOUSES[k][2]} ${esc(l)}</button>`).join('')}</div>
      <label class="f"><span>Instagram (optional)</span><input class="inp" name="instagram" placeholder="@yourhandle" value="${esc(d.instagram || '')}"></label>`,
      mount: (box) => { box._g = { house: chipGroup(box.querySelector('[data-group=house]')) }; },
      read: (box, f) => {
        const prompts = [0, 1, 2].map((i) => ({ q: f['pq' + i], a: f['pa' + i] })).filter((p) => p.q && p.a);
        const out = { ...f, prompts, house: box._g.house(), interests: f.interests ? f.interests.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 15) : [] };
        for (const i of [0, 1, 2]) { delete out['pq' + i]; delete out['pa' + i]; }
        return out;
      } },
    { t: 'One last thing', s: 'Spectrum is a safe space. Please read and agree.', html: () => `
      <div class="card" style="margin-bottom:16px;font-size:14px;color:#cfcbd9;line-height:1.6">
        <b style="color:#fff">Our community promise</b><br>
        • Be kind. No hate, harassment or outing anyone.<br>
        • Consent first, always. Respect a no.<br>
        • Be real. No fake profiles, no selling.<br>
        • Report anything that feels wrong. We review every report.
      </div>
      <div class="legal">${icon('shield', 'sm')}<p><b>Be genuine.</b> Fake profiles, impersonating someone, or doing anything illegal on Spectrum will get your account removed, and legal action will be taken against you.</p></div>
      <div class="toggle"><div><b>I'm 18 or older and I agree</b><small>To the Terms, Privacy Policy and community promise</small></div><label class="sw"><input type="checkbox" name="agree_terms" ${d.agree_terms ? 'checked' : ''}><i></i></label></div>`,
      check: async (f) => { if (!f.agree_terms) throw { message: 'Please agree to continue' }; } },
  ];

  const pick = (box, name) => { const b = box.querySelector(`[data-opt=${name}][aria-pressed=true]`); return b ? b.dataset.v : null; };

  function draw() {
    const st = STEPS[step];
    const box = frame(`
      <div class="prog"><i style="width:${((step + 1) / (STEPS.length + 1)) * 100}%"></i></div>
      <div class="stepn">Step ${step + 1} of ${STEPS.length + 1}</div>
      <h1>${st.t}</h1><p class="sub">${st.s}</p>
      ${st.skip ? '<button type="button" class="skipb" id="sk">Skip this step →</button>' : ''}
      <form id="f" novalidate>${st.html()}
        <div class="wiz-acts">${step ? '<button type="button" class="btn g" id="bk">Back</button>' : ''}<button class="btn p" id="nx">${step === STEPS.length - 1 ? 'Create account' : 'Continue'}</button></div>
      </form>
      ${step === 0 ? '<p class="alt">Already have an account? <a href="/app/login">Log in</a></p>' : ''}`);
    const f = box.querySelector('#f');
    f.addEventListener('click', (e) => {
      const b = e.target.closest('[data-opt]');
      if (!b) return;
      f.querySelectorAll(`[data-opt=${b.dataset.opt}]`).forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true');
    });
    st.mount && st.mount(f);
    const read = () => {
      const raw = {};
      f.querySelectorAll('[name]').forEach((el) => { raw[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim(); });
      f.querySelectorAll('[data-opt]').forEach((b) => { if (!(b.dataset.opt in raw)) raw[b.dataset.opt] = pick(f, b.dataset.opt); });
      return st.read ? st.read(f, raw) : raw;
    };
    const bk = box.querySelector('#bk');
    if (bk) bk.onclick = () => { Object.assign(d, read()); saveDraft(d); step--; draw(); };
    const sk = box.querySelector('#sk');
    if (sk) sk.onclick = () => { Object.assign(d, read()); saveDraft(d); step++; draw(); };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const btn = box.querySelector('#nx'); btn.disabled = true;
      try {
        const v = read();
        if (st.check) await st.check(v);
        Object.assign(d, v); saveDraft(d);
        if (step < STEPS.length - 1) { step++; draw(); return; }
        await register();
      } catch (err) { showFieldError(f, err); btn.disabled = false; }
    };
  }

  async function register() {
    const body = { ...d };
    for (const k of Object.keys(body)) if (body[k] === '' || body[k] === null) delete body[k];
    if (!body.looking_for.some((x) => x === 'dating' || x === 'casual')) delete body.show_me;
    try {
      await POST('/api/auth/register', body);
    } catch (err) {
      // send the person back to the step with the problem
      const where = { email: 0, phone: 0, password: 0, name: 1, username: 1, dob: 1, city: 1, gender: 2, orientation: 2, alias: 3, rel_status: 4, looking_for: 4 };
      if (err.field && where[err.field] !== undefined) { step = where[err.field]; draw(); }
      throw err;
    }
    try { sessionStorage.removeItem(DRAFT); } catch {}
    await loadMe();
    photosStep();
  }

  function photosStep() {
    const box = frame(`
      <div class="prog"><i style="width:100%"></i></div>
      <div class="stepn">Last step</div>
      <h1>Add your photos</h1><p class="sub">Up to 6. ${S.me.profile.closeted ? 'In closeted mode they stay hidden until you match.' : 'Profiles with photos get far more connections.'}</p>
      <div class="photo-grid" id="pg"></div>
      <div class="wiz-acts"><button class="btn g" id="skip">Skip for now</button><button class="btn p" id="done">Start exploring</button></div>`);
    const photos = [];
    const drawGrid = () => {
      box.querySelector('#pg').innerHTML = Array.from({ length: 6 }, (_, i) => photos[i]
        ? `<div class="ph"><img src="${esc(photos[i].url)}" alt=""><span class="n">${i + 1}</span></div>`
        : `<div class="ph"><label class="add">${icon('plus', 'lg')}<input type="file" accept="image/*" ${i === photos.length ? '' : 'disabled'} aria-label="Add photo"></label></div>`).join('');
      box.querySelectorAll('input[type=file]').forEach((inp) => inp.onchange = async () => {
        const file = inp.files[0]; if (!file) return;
        inp.closest('.ph').innerHTML = '<div class="spin" style="margin:auto;position:absolute;inset:0"></div>';
        try {
          const up = await upload(await shrinkImage(file), 'photo');
          const r = await POST('/api/me/photos', { media_key: up.key });
          photos.push(r);
        } catch (e) { oops(e); }
        drawGrid();
      });
    };
    drawGrid();
    const finish = async () => { await afterLogin(); toast('Welcome to Spectrum 🌈'); };
    box.querySelector('#skip').onclick = finish;
    box.querySelector('#done').onclick = finish;
  }

  draw();
}
