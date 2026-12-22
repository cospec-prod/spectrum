// End-to-end test against a running `wrangler dev` (default http://127.0.0.1:8787).
// Run: npm run dev   (in one terminal)   then   npm test
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
let pass = 0, fail = 0;
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✓', label); }
  else { fail++; console.log('  ✗', label, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); }
};
const section = (t) => console.log('\n' + t);
const uniq = Date.now().toString(36);

async function api(method, path, { token, body, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (token) h.authorization = 'Bearer ' + token;
  let b;
  if (raw) b = raw;
  else if (body !== undefined) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await fetch(BASE + path, { method, headers: h, body: b });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(200)]);
const upload = (token, purpose, buf, type) => api('POST', '/api/media?purpose=' + purpose, { token, raw: buf, headers: { 'content-type': type } });

const base = (o) => ({
  password: 'rainbow123', dob: '1997-05-14', agree_terms: true, city: 'Delhi', area: 'Hauz Khas',
  rel_status: 'single', out_to: 'friends', out_since: 2016, house: 'gulabi',
  interests: ['Books', 'Dance'], languages: ['Hindi', 'English'], diet: 'Vegetarian',
  prompts: [{ q: 'A perfect Sunday looks like', a: 'Chai, a book and a long walk' }],
  lat: 28.55, lng: 77.2, ...o,
});

section('1. Options and registration');
let r = await api('GET', '/api/options');
ok(r.status === 200 && r.data.gender.includes('Trans woman') && r.data.rel_style.length === 5, 'options list every registration choice');
ok(!r.data.gender.some((g) => /hijra|kinnar/i.test(g)), 'gender list no longer has Hijra / Kinnar');
ok(['pronouns', 'gender', 'orientation', 'rel_status', 'rel_style', 'looking_for', 'out_to', 'education', 'drinking', 'smoking', 'workout', 'kids', 'zodiac', 'personality', 'diet', 'religion', 'languages']
  .every((k) => r.data[k].some((x) => (Array.isArray(x) ? x[1] : x) === 'Other')), 'every choice list has Other');

r = await api('POST', '/api/auth/register', { body: base({ name: 'Kid', email: `kid${uniq}@t.in`, dob: '2012-01-01', gender: 'Man', orientation: 'Gay', looking_for: ['friends'] }) });
ok(r.status === 400 && r.data.code === 'underage', 'under-18 sign-up is refused', r.data);
r = await api('POST', '/api/auth/register', { body: base({ name: 'X', phone: '12345', gender: 'Man', orientation: 'Gay', looking_for: ['friends'] }) });
ok(r.status === 400 && r.data.field === 'phone', 'bad phone number is refused', r.data);
r = await api('POST', '/api/auth/register', { body: base({ name: 'X', email: `x${uniq}@t.in`, gender: 'Woman', orientation: 'Lesbian', looking_for: ['friends'], visibility: 'closeted' }) });
ok(r.status === 400 && r.data.field === 'alias', 'closeted sign-up needs an alias', r.data);
r = await api('POST', '/api/auth/register', { body: base({ name: 'X', email: `x${uniq}@t.in`, password: 'short', gender: 'Man', orientation: 'Gay', looking_for: ['friends'] }) });
ok(r.status === 400 && r.data.field === 'password', 'weak password is refused');

const aarav = await api('POST', '/api/auth/register', { body: base({
  name: 'Aarav', username: 'aarav' + uniq.slice(-5), email: `aarav${uniq}@t.in`, phone: '98' + uniq.replace(/\D/g, '').padEnd(8, '1').slice(0, 8),
  gender: 'Man', pronouns: 'he/him', orientation: 'Gay', looking_for: ['friends', 'dating'], show_me: ['Man'],
  rel_style: 'monogamous', height_cm: 178, job_title: 'Designer', zodiac: 'Leo', bio: 'Designer who dances badly.' }) });
ok(aarav.status === 201 && aarav.data.token, 'Aarav registers with email + phone', aarav.data);
const A = aarav.data.token, Aid = aarav.data.user.id;
ok((aarav.headers.get('set-cookie') || '').includes('HttpOnly'), 'session cookie is HttpOnly');

const rohanPhone = '97' + (Date.now() % 1e8).toString().padStart(8, '3');
const rohan = await api('POST', '/api/auth/register', { body: base({
  name: 'Rohan', phone: rohanPhone, gender: 'Man', orientation: 'Bisexual', looking_for: ['friends', 'dating', 'casual'], show_me: ['Man', 'Non-binary'],
  rel_status: 'single', rel_style: 'open', lat: 28.56, lng: 77.21 }) });
ok(rohan.status === 201, 'Rohan registers with phone only', rohan.data);
const R = rohan.data.token, Rid = rohan.data.user.id;

const meera = await api('POST', '/api/auth/register', { body: base({
  name: 'Meera Kapoor', alias: 'Mira', visibility: 'closeted', email: `meera${uniq}@t.in`, gender: 'Woman', orientation: 'Lesbian',
  looking_for: ['friends', 'activity'], out_to: 'few', lat: 28.54, lng: 77.19 }) });
ok(meera.status === 201, 'Meera registers as closeted with an alias', meera.data);
const M = meera.data.token, Mid = meera.data.user.id;

const admin = await api('POST', '/api/auth/register', { body: base({ name: 'Admin', email: 'admin@spectrum.test', gender: 'Non-binary', orientation: 'Queer', looking_for: ['community'] }) });
let AD;
if (admin.status === 201) { AD = admin.data.token; ok(admin.data.user.role === 'admin', 'ADMIN_EMAILS sign-up gets admin role'); }
else { const l = await api('POST', '/api/auth/login', { body: { login: 'admin@spectrum.test', password: 'rainbow123' } }); AD = l.data.token; ok(l.data.user.role === 'admin', 'admin logs in'); }

r = await api('POST', '/api/auth/register', { body: base({ name: 'Dup', email: `aarav${uniq}@t.in`, gender: 'Man', orientation: 'Gay', looking_for: ['friends'] }) });
ok(r.status === 409, 'duplicate email is refused');

section('2. Login, session, profile');
r = await api('POST', '/api/auth/login', { body: { login: rohanPhone, password: 'rainbow123' } });
ok(r.status === 200 && r.data.token, 'login with mobile number (no +91)');
r = await api('POST', '/api/auth/login', { body: { login: `AARAV${uniq}@t.in`, password: 'rainbow123' } });
ok(r.status === 200, 'login with email, any letter case');
r = await api('POST', '/api/auth/login', { body: { login: `aarav${uniq}@t.in`, password: 'nope12345' } });
ok(r.status === 401, 'wrong password is refused');
r = await api('GET', '/api/me');
ok(r.status === 401, '/api/me needs login');
r = await api('GET', '/api/me', { token: A });
ok(r.status === 200 && r.data.profile.name === 'Aarav' && r.data.profile.prompts.length === 1 && r.data.level.name === 'Fresh Face', 'me returns full profile and level', r.data);
r = await api('PATCH', '/api/me/profile', { token: A, body: { bio: 'Designer. Dances badly, cooks well.', personality: 'ENFP', instagram: '@aarav.designs', interests: ['Books', 'Dance', 'Cooking'] } });
ok(r.status === 200 && r.data.profile.personality === 'ENFP' && r.data.profile.instagram === 'aarav.designs', 'edit profile');
r = await api('PATCH', '/api/me/profile', { token: A, body: { dob: '2000-01-01' } });
ok(r.status === 400, 'date of birth cannot be changed');
r = await api('PATCH', '/api/me/profile', { token: A, body: { gender: 'Wizard' } });
ok(r.status === 400 && r.data.field === 'gender', 'invalid choice is refused');

section('3. Photos and media privacy');
let up = await upload(A, 'photo', PNG, 'image/png');
ok(up.status === 201 && up.data.key.startsWith('photo/'), 'upload a photo to R2', up.data);
r = await api('POST', '/api/me/photos', { token: A, body: { media_key: up.data.key } });
ok(r.status === 201, 'attach photo to profile');
const aPhoto = r.data.url;
const mUp = await upload(M, 'photo', PNG, 'image/png');
await api('POST', '/api/me/photos', { token: M, body: { media_key: mUp.data.key } });
r = await fetch(BASE + aPhoto, { headers: { authorization: 'Bearer ' + R } });
ok(r.status === 200 && r.headers.get('content-type') === 'image/png', 'out member’s photo visible to others');
r = await fetch(BASE + '/media/' + mUp.data.key, { headers: { authorization: 'Bearer ' + A } });
ok(r.status === 403, 'closeted member’s photo is blocked before a match');
r = await fetch(BASE + '/media/' + mUp.data.key, { headers: { authorization: 'Bearer ' + M } });
ok(r.status === 200, 'closeted member sees their own photo');
r = await fetch(BASE + aPhoto);
ok(r.status === 401, 'photos need login');
r = await upload(A, 'photo', Buffer.from('<svg/>'), 'image/svg+xml');
ok(r.status === 400, 'disallowed file type is refused');

section('3b. Spectrum Plus');
r = await api('GET', '/api/plus', { token: A });
ok(r.status === 200 && !r.data.active && r.data.plans.map((p) => p.amount).join() === '49900,199900,299900', 'Plus plans are ₹499 / ₹1,999 / ₹2,999 and Plus starts off', r.data);
r = await api('GET', '/api/discover?mode=dating', { token: A });
ok(r.status === 402 && r.data.code === 'plus_required', 'Unwind needs Plus', r.data);
r = await api('GET', '/api/plans', { token: A });
ok(r.status === 402 && r.data.code === 'plus_required', 'Real needs Plus');
r = await api('GET', '/api/feed', { token: A });
ok(r.status === 200, 'Home feed stays free');
r = await api('POST', '/api/plus/checkout', { token: A, body: { plan: 'year' } });
ok(r.status === 503 || (r.status === 200 && r.data.razorpay.amount === 299900), 'checkout starts a ₹2,999 payment (or says payments are off)', r.data);
r = await api('POST', '/api/plus/checkout', { token: A, body: { plan: 'lifetime' } });
ok(r.status === 400, 'unknown plan is refused');
for (const t of [A, R, M]) await api('POST', '/api/plus/dev-activate', { token: t, body: { plan: 'month' } });
r = await api('GET', '/api/me', { token: A });
ok(r.data.plus && r.data.plus.active && r.data.plus.until > Date.now() + 29 * 864e5, 'Plus is on for 30 days', r.data.plus);
await api('POST', '/api/plus/dev-activate', { token: A, body: { plan: 'halfyear' } });
r = await api('GET', '/api/plus', { token: A });
ok(r.data.until > Date.now() + 211 * 864e5, 'buying again adds on top of the time left');

section('4. Discovery');
r = await api('GET', '/api/discover?mode=dating', { token: A });
ok(r.status === 200 && r.data.people.some((p) => p.id === Rid), 'Aarav sees Rohan in Dating', r.data);
ok(!r.data.people.some((p) => p.id === Mid), 'Meera (not dating) is not in Dating');
r = await api('GET', '/api/discover?mode=casual', { token: A });
ok(r.data.needs_opt_in === true, 'Casual needs opting in first');
r = await api('GET', '/api/discover?mode=friends', { token: A });
const mCard = r.data.people.find((p) => p.id === Mid);
ok(mCard && mCard.name === 'Mira' && mCard.photos_locked && mCard.photos.length === 0 && !mCard.area, 'closeted Meera shows alias, no photos, no area', mCard);
const rCard = r.data.people.find((p) => p.id === Rid);
ok(rCard && rCard.distance_km !== null && rCard.distance_km < 3, 'distance is calculated', rCard && rCard.distance_km);

section('5. Likes, Likes you, match');
r = await api('POST', '/api/likes', { token: A, body: { to: Rid, mode: 'dating', comment: 'Love your Sunday plan!' } });
ok(r.status === 200 && r.data.matched === false, 'Aarav likes Rohan, not a match yet');
r = await api('GET', '/api/discover?mode=dating', { token: A });
ok(!r.data.people.some((p) => p.id === Rid), 'liked person leaves the deck');
r = await api('GET', '/api/notifications', { token: R });
ok(r.data.likes_waiting === 1 && r.data.notifications.some((n) => n.type === 'like'), 'Rohan is told someone likes him', r.data);
r = await api('GET', '/api/likes/incoming', { token: R });
ok(r.data.people.length === 1 && r.data.people[0].id === Aid && r.data.people[0].comment, 'Likes you shows Aarav with his comment');
r = await api('POST', `/api/likes/incoming/${Aid}/accept`, { token: R });
ok(r.status === 200 && r.data.matched && r.data.conv_id, 'Rohan accepts: it’s a match with a chat', r.data);
const conv = r.data.conv_id, matchId = r.data.match_id;
r = await api('GET', '/api/matches?scope=unwind', { token: A });
ok(r.data.matches.length === 1 && r.data.matches[0].person.id === Rid, 'match appears for Aarav');
r = await api('POST', '/api/likes', { token: A, body: { to: Mid, mode: 'friends' } });
r = await api('POST', `/api/likes/incoming/${Aid}/decline`, { token: M });
ok(r.status === 200, 'Meera declines Aarav’s request quietly');
r = await api('POST', '/api/likes', { token: A, body: { to: Aid, mode: 'dating' } });
ok(r.status === 400, 'cannot like yourself');

section('6. Live chat');
const wsUrl = (t) => BASE.replace('http', 'ws') + `/api/conversations/${conv}/ws?token=${t}`;
const got = [];
const wsR = new WebSocket(wsUrl(R));
const wsA = new WebSocket(wsUrl(A));
wsR.onmessage = (e) => got.push(JSON.parse(e.data));
await Promise.all([new Promise((res, rej) => { wsR.onopen = res; wsR.onerror = rej; }), new Promise((res, rej) => { wsA.onopen = res; wsA.onerror = rej; })]);
ok(true, 'both connect to the chat WebSocket');
wsA.send(JSON.stringify({ type: 'typing', typing: true }));
r = await api('POST', `/api/conversations/${conv}/messages`, { token: A, body: { body: 'Hey Rohan! Chai this weekend?' } });
ok(r.status === 201 && r.data.body.startsWith('Hey'), 'Aarav sends a message');
await new Promise((res) => setTimeout(res, 800));
ok(got.some((e) => e.type === 'typing' && e.user_id === Aid), 'Rohan sees “typing…” live', got);
ok(got.some((e) => e.type === 'message' && e.message.body.startsWith('Hey')), 'Rohan receives the message live', got);
r = await api('GET', '/api/conversations', { token: R });
ok(r.data.conversations.find((c) => c.id === conv)?.unread === 1, 'unread count is 1 for Rohan');
await api('POST', `/api/conversations/${conv}/read`, { token: R });
r = await api('GET', '/api/conversations', { token: R });
ok(r.data.conversations.find((c) => c.id === conv)?.unread === 0, 'read clears unread');
r = await api('GET', `/api/conversations/${conv}/messages`, { token: R });
ok(r.data.messages.length === 1, 'message history');
r = await api('GET', `/api/conversations/${conv}/messages`, { token: M });
ok(r.status === 404, 'outsiders cannot read the chat');
wsA.close(); wsR.close();

section('7. Afterglow');
r = await api('GET', '/api/afterglow', { token: A });
ok(r.data.people.length === 1 && r.data.people[0].review === null, 'Rohan waits for a review');
r = await api('POST', '/api/afterglow', { token: A, body: { user_id: Rid, stars: 5, tags: ['Respectful', 'On time'], note: 'Lovely evening' } });
ok(r.status === 200 && r.data.earned === 5, 'review saved, +5 Glitter');
r = await api('POST', '/api/afterglow', { token: A, body: { user_id: Mid, stars: 4 } });
ok(r.status === 403, 'cannot review someone you never connected with');

section('8. Home feed and Reel');
r = await api('POST', '/api/posts', { token: A, body: { body: 'First kiki at Lodhi this Sunday 🌈' } });
ok(r.status === 201, 'text post');
const postId = r.data.id;
r = await api('POST', '/api/posts', { token: A, body: { kind: 'reel', body: 'no video' } });
ok(r.status === 400, 'reel without a video is refused');
up = await upload(R, 'reel', MP4, 'video/mp4');
r = await api('POST', '/api/posts', { token: R, body: { kind: 'reel', body: 'Ballroom practice', media_key: up.data.key } });
ok(r.status === 201, 'reel with video');
r = await api('GET', '/api/reels', { token: A });
ok(r.data.posts.length >= 1 && r.data.posts[0].media_type === 'video', 'Reel feed');
r = await fetch(BASE + '/media/' + up.data.key, { headers: { authorization: 'Bearer ' + A, range: 'bytes=0-9' } });
ok(r.status === 206 && r.headers.get('content-range').startsWith('bytes 0-9/'), 'videos stream with range requests');
r = await api('POST', `/api/posts/${postId}/like`, { token: R });
ok(r.data.likes === 1, 'like a post');
r = await api('POST', `/api/posts/${postId}/comments`, { token: M, body: { body: 'Count me in!' } });
ok(r.status === 201, 'comment');
r = await api('GET', `/api/posts/${postId}/comments`, { token: A });
ok(r.data.comments[0].author.name === 'Mira' && r.data.comments[0].author.avatar === null, 'closeted commenter shows alias, no avatar');
r = await api('GET', '/api/feed', { token: M });
ok(r.data.posts.some((p) => p.id === postId && p.comments === 1), 'Home feed');
await api('POST', `/api/follows/${Aid}`, { token: R });
r = await api('GET', '/api/feed?scope=following', { token: R });
ok(r.data.posts.some((p) => p.id === postId), 'following feed');
r = await api('GET', `/api/users/${Aid}`, { token: R });
ok(r.data.followers === 1 && r.data.i_follow && r.data.matched, 'profile counts and match flag');

section('9. Real: plans and bookings');
const soon = Date.now() + 3 * 864e5;
r = await api('POST', '/api/plans', { token: A, body: { title: 'Morning walk club', category: 'Fitness', starts_at: soon, place: 'Lodhi Garden', address: 'Gate 1, Lodhi Road', capacity: 2 } });
ok(r.status === 201, 'create a free plan');
const planId = r.data.id;
r = await api('GET', `/api/plans/${planId}`, { token: R });
ok(r.data.address === null && r.data.spots_left === 2, 'address hidden before booking');
r = await api('POST', `/api/plans/${planId}/book`, { token: R, body: { qty: 1 } });
ok(r.status === 201 && r.data.status === 'confirmed', 'book a free plan');
r = await api('GET', `/api/plans/${planId}`, { token: R });
ok(r.data.address === 'Gate 1, Lodhi Road' && r.data.my_booking.status === 'confirmed', 'address shown after booking');
r = await api('POST', `/api/plans/${planId}/book`, { token: M, body: { qty: 2 } });
ok(r.status === 409, 'cannot overbook', r.data);
r = await api('GET', `/api/plans/${planId}/guests`, { token: A });
ok(r.data.total === 1, 'host sees guest list');
r = await api('GET', `/api/plans/${planId}/guests`, { token: R });
ok(r.status === 403, 'guests cannot see the guest list');
r = await api('POST', '/api/plans', { token: A, body: { title: 'Rooftop dinner', category: 'Dinners', starts_at: soon, price: 99900 } });
ok(r.status === 403, 'paid plans need host approval');
await api('POST', '/api/me/host', { token: A });
r = await api('POST', `/api/admin/hosts/${Aid}`, { token: AD, body: { approve: true } });
ok(r.status === 200, 'admin approves host');
r = await api('POST', '/api/plans', { token: A, body: { title: 'Rooftop dinner', category: 'Dinners', starts_at: soon, price: 99900, capacity: 20 } });
ok(r.status === 201, 'approved host creates paid plan');
r = await api('POST', `/api/plans/${r.data.id}/book`, { token: R, body: {} });
ok(r.status === 503, 'paid booking waits for Razorpay keys', r.data);
r = await api('GET', '/api/plans?category=Fitness', { token: M });
ok(r.data.plans.some((p) => p.id === planId), 'browse plans by category');
r = await api('GET', '/api/me/bookings', { token: R });
ok(r.data.plans.length === 1, 'my bookings');

section('10. Spaces and counselling');
r = await api('GET', '/api/spaces', { token: M });
ok(r.data.spaces.length >= 8, 'starter spaces exist');
r = await api('POST', '/api/spaces/sp_comingout/join', { token: M });
ok(r.data.joined && r.data.conv_id, 'join a space');
r = await api('POST', `/api/conversations/${r.data.conv_id}/messages`, { token: M, body: { body: 'Hi everyone 💚' } });
ok(r.status === 201, 'post in the space chat');
r = await api('POST', '/api/spaces', { token: R, body: { name: 'Delhi runners ' + uniq.slice(-4), emoji: '🏃', color: '#3ddc84' } });
ok(r.status === 201, 'create a space');
r = await api('GET', '/api/counsellors?kind=career', { token: M });
ok(r.data.crisis_line.number === '14416', 'counsellors list includes the crisis line');
if (r.data.counsellors.length) {
  const c = r.data.counsellors[0];
  r = await api('POST', `/api/counsellors/${c.id}/book`, { token: M, body: { slot: c.slots[0] } });
  ok(r.status === 503, 'counselling payment waits for Razorpay keys');
}
r = await api('GET', '/api/houses', { token: M });
ok(r.data.houses.length === 4, 'house leaderboard');

section('11. Safety');
const kabirPhone = '96' + (Date.now() % 1e8).toString().padStart(8, '7');
const kabir = await api('POST', '/api/auth/register', { body: base({ name: 'Kabir', phone: kabirPhone, gender: 'Man', orientation: 'Gay', looking_for: ['friends', 'dating'], show_me: ['Man'] }) });
const K = kabir.data.token, Kid = kabir.data.user.id;
await api('POST', '/api/plus/dev-activate', { token: K, body: { plan: 'month' } });
r = await api('GET', '/api/discover?mode=dating', { token: K });
ok(r.data.people.some((p) => p.id === Rid), 'Kabir sees Rohan before contacts are hidden');
r = await api('PUT', '/api/me/contacts', { token: R, body: { phones: [kabirPhone] } });
ok(r.data.saved === 1, 'Rohan hides from his contacts');
r = await api('GET', '/api/discover?mode=dating', { token: K });
ok(!r.data.people.some((p) => p.id === Rid), 'Kabir (in Rohan’s contacts) no longer sees Rohan');
r = await api('POST', `/api/blocks/${Kid}`, { token: M });
r = await api('GET', `/api/users/${Mid}`, { token: K });
ok(r.status === 404, 'blocked person cannot open your profile');
r = await api('POST', '/api/reports', { token: M, body: { target_type: 'user', target_id: Kid, reason: 'harass', details: 'test report' } });
ok(r.status === 201, 'report a user');
r = await api('GET', '/api/admin/reports', { token: AD });
ok(r.data.reports.some((x) => x.target_id === Kid), 'admin sees the report');
r = await api('GET', '/api/admin/reports', { token: A });
ok(r.status === 403, 'non-admins cannot see reports');
r = await api('POST', `/api/admin/users/${Kid}/ban`, { token: AD, body: {} });
r = await api('POST', '/api/auth/login', { body: { login: kabirPhone, password: 'rainbow123' } });
ok(r.status === 403, 'banned account cannot log in');
r = await api('GET', '/api/me', { token: K });
ok(r.status === 401, 'banned account’s sessions are ended');
r = await fetch(BASE + '/api/posts', { method: 'POST', headers: { cookie: 'sp_session=' + A, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"body":"x"}' });
ok(r.status === 403, 'cross-site request with cookie is blocked');

section('12. Password reset and account');
r = await api('POST', '/api/auth/forgot', { body: { login: `aarav${uniq}@t.in` } });
ok(r.status === 200 && /^\d{6}$/.test(r.data.dev_code || ''), 'reset code issued (shown only in dev mode)', r.data);
r = await api('POST', '/api/auth/reset', { body: { login: `aarav${uniq}@t.in`, code: '000000', password: 'newpass123' } });
ok(r.status === 400, 'wrong code is refused');
const code = (await api('POST', '/api/auth/forgot', { body: { login: `aarav${uniq}@t.in` } })).data.dev_code;
r = await api('POST', '/api/auth/reset', { body: { login: `aarav${uniq}@t.in`, code, password: 'newpass123' } });
ok(r.status === 200, 'password reset with the code');
r = await api('GET', '/api/me', { token: A });
ok(r.status === 401, 'old sessions end after a reset');
r = await api('POST', '/api/auth/login', { body: { login: `aarav${uniq}@t.in`, password: 'newpass123' } });
ok(r.status === 200, 'log in with the new password');
const A2 = r.data.token;
r = await api('GET', '/api/me/glitter', { token: A2 });
ok(r.data.glitter > 0 && r.data.history.length > 0, `Glitter earned along the way: ${r.data.glitter}`);
r = await api('DELETE', '/api/me', { token: M, body: { password: 'rainbow123' } });
ok(r.status === 200, 'delete account');
r = await api('POST', '/api/auth/login', { body: { login: `meera${uniq}@t.in`, password: 'rainbow123' } });
ok(r.status === 401, 'deleted account is gone');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
