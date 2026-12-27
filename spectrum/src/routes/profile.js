// Your own profile: read, edit, photos, settings, verification.
import { json, readJson, bad, notFound, forbidden } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { id, now } from '../lib/crypto.js';
import * as v from '../lib/validate.js';
import { publicProfile, photosOf, myProfile, levelFor, award, LEVELS, blockedBetween, isMatched } from '../lib/core.js';
import { plusStatus } from '../lib/plus.js';

// Turns a request body into profile columns. With partial=true only sent fields are read.
export function parseProfile(b, { partial = false } = {}) {
  const has = (k) => !partial || k in b;
  const o = {};
  if (has('name')) o.name = v.str(b.name, 'name', { min: 1, max: 50, required: true });
  if (has('alias')) o.alias = v.str(b.alias, 'alias', { max: 30 });
  if (has('username')) o.username = v.username(b.username);
  if (has('city')) o.city = v.str(b.city, 'city', { max: 60 });
  if (has('area')) o.area = v.str(b.area, 'area', { max: 60 });
  if (has('lat')) o.lat = v.num(b.lat, 'lat', -90, 90);
  if (has('lng')) o.lng = v.num(b.lng, 'lng', -180, 180);
  if (has('gender')) o.gender = v.oneOf(b.gender, 'gender', v.OPTIONS.gender, { required: !partial });
  if (has('gender_custom')) o.gender_custom = v.str(b.gender_custom, 'gender_custom', { max: 40 });
  if (has('pronouns')) o.pronouns = v.str(b.pronouns, 'pronouns', { max: 30 });
  if (has('orientation')) o.orientation = v.oneOf(b.orientation, 'orientation', v.OPTIONS.orientation, { required: !partial });
  if (has('out_since')) o.out_since = v.int(b.out_since, 'out_since', 1940, new Date().getUTCFullYear());
  if (has('out_to')) o.out_to = v.oneOf(b.out_to, 'out_to', v.OPTIONS.out_to);
  if (has('visibility')) o.visibility = v.oneOf(b.visibility, 'visibility', v.OPTIONS.visibility) || 'out';
  if (has('rel_status')) o.rel_status = v.oneOf(b.rel_status, 'relationship status', v.OPTIONS.rel_status, { required: !partial });
  if (has('rel_style')) o.rel_style = v.oneOf(b.rel_style, 'relationship style', v.OPTIONS.rel_style);
  if (has('looking_for')) o.looking_for = JSON.stringify(v.manyOf(b.looking_for, 'looking_for', v.OPTIONS.looking_for, { min: 1 }));
  if (has('show_me')) o.show_me = JSON.stringify(v.manyOf(b.show_me, 'show_me', v.OPTIONS.gender));
  if (has('age_min')) o.age_min = v.int(b.age_min, 'age_min', 18, 99) ?? 18;
  if (has('age_max')) o.age_max = v.int(b.age_max, 'age_max', 18, 99) ?? 60;
  if (has('max_km')) o.max_km = v.int(b.max_km, 'max_km', 1, 5000) ?? 50;
  if (has('height_cm')) o.height_cm = v.int(b.height_cm, 'height_cm', 120, 230);
  if (has('languages')) o.languages = JSON.stringify(v.manyOf(b.languages, 'languages', v.OPTIONS.languages, { max: 8 }));
  if (has('education')) o.education = v.oneOf(b.education, 'education', v.OPTIONS.education);
  if (has('job_title')) o.job_title = v.str(b.job_title, 'job_title', { max: 60 });
  if (has('company')) o.company = v.str(b.company, 'company', { max: 60 });
  if (has('religion')) o.religion = v.oneOf(b.religion, 'religion', v.OPTIONS.religion);
  for (const k of ['diet', 'drinking', 'smoking', 'workout', 'pets', 'kids', 'zodiac', 'personality'])
    if (has(k)) o[k] = v.oneOf(b[k], k, v.OPTIONS[k]);
  if (has('bio')) o.bio = v.str(b.bio, 'bio', { max: 500 });
  if (has('prompts')) o.prompts = JSON.stringify(v.prompts(b.prompts));
  if (has('interests')) o.interests = JSON.stringify(v.tags(b.interests, 'interests', { max: 15 }));
  if (has('activities')) o.activities = JSON.stringify(v.tags(b.activities, 'activities', { max: 15 }));
  if (has('house')) o.house = v.oneOf(b.house, 'house', v.OPTIONS.house);
  if (has('instagram')) {
    const ig = v.str(b.instagram, 'instagram', { max: 31 });
    if (ig && !/^@?[A-Za-z0-9_.]{1,30}$/.test(ig)) throw bad('Instagram handle looks wrong', { field: 'instagram' });
    o.instagram = ig ? ig.replace(/^@/, '') : null;
  }
  for (const k of ['show_distance', 'show_age', 'hide_contacts', 'incognito']) if (k in b) o[k] = v.bool(b[k]);

  if (o.visibility === 'closeted' && !o.alias && !partial) throw bad('Closeted profiles need an alias', { field: 'alias' });
  if (o.age_min && o.age_max && o.age_min > o.age_max) throw bad('Minimum age is above maximum age', { field: 'age_min' });
  return o;
}

// How complete is the profile? Used for the progress bar and a one-time Glitter reward.
export function completeness(p, photoCount) {
  const checks = [p.bio, p.city, p.gender, p.orientation, p.rel_status, p.house, p.out_to,
    v.J(p.prompts, []).length, v.J(p.interests, []).length, v.J(p.languages, []).length, photoCount, p.diet, p.education];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

async function fullMe(env, userId) {
  const p = await myProfile(env, userId);
  if (!p) throw notFound('Profile not found');
  const u = await env.DB.prepare('SELECT id, email, phone, role, email_verified, phone_verified, created_at, plus_until FROM users WHERE id = ?').bind(userId).first();
  const photos = (await photosOf(env, [userId]))[userId] || [];
  const pub = publicProfile(p, photos, null, { self: true });
  return {
    account: u,
    profile: {
      ...pub,
      name: p.name, alias: p.alias, username: p.username, area: p.area, dob: p.dob,
      gender: p.gender, gender_custom: p.gender_custom, out_since: p.out_since, visibility: p.visibility,
      job_title: p.job_title, company: p.company, instagram: p.instagram,
      lat: p.lat, lng: p.lng,
      show_me: v.J(p.show_me, []), age_min: p.age_min, age_max: p.age_max, max_km: p.max_km,
      show_distance: !!p.show_distance, show_age: !!p.show_age, hide_contacts: !!p.hide_contacts, incognito: !!p.incognito,
      verify_status: p.verify_status, host_status: p.host_status,
      photos: photos.map((ph) => ({ id: ph.id, url: '/media/' + ph.media_key })),
      photos_locked: false,
    },
    plus: plusStatus(u),
    level: levelFor(p.glitter),
    levels: LEVELS,
    completeness: completeness(p, photos.length),
  };
}

export function profileRoutes(r) {
  r.get('/api/me', async (ctx) => {
    const u = await requireUser(ctx);
    return fullMe(ctx.env, u.id);
  });

  r.patch('/api/me/profile', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    if ('dob' in b) throw bad('Date of birth can’t be changed. Contact support if it’s wrong.', { field: 'dob' });
    const o = parseProfile(b, { partial: true });
    const cur = await myProfile(ctx.env, u.id);
    const vis = o.visibility || cur.visibility;
    if (vis === 'closeted' && !(o.alias ?? cur.alias)) throw bad('Closeted profiles need an alias', { field: 'alias' });
    if ((o.age_min ?? cur.age_min) > (o.age_max ?? cur.age_max)) throw bad('Minimum age is above maximum age', { field: 'age_min' });
    if (o.username && o.username !== cur.username) {
      const taken = await ctx.env.DB.prepare('SELECT 1 FROM profiles WHERE username = ? AND user_id != ?').bind(o.username, u.id).first();
      if (taken) throw bad('That username is taken', { field: 'username' });
    }
    const keys = Object.keys(o);
    if (keys.length) {
      await ctx.env.DB.prepare(`UPDATE profiles SET ${keys.map((k) => k + ' = ?').join(', ')}, updated_at = ? WHERE user_id = ?`)
        .bind(...keys.map((k) => o[k]), now(), u.id).run();
    }
    const me = await fullMe(ctx.env, u.id);
    if (me.completeness >= 85) await award(ctx.env, u.id, 'profile_complete');
    return me;
  });

  // Photos: upload the file to /api/media first, then attach its key here.
  r.post('/api/me/photos', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const key = v.str(b.media_key, 'media_key', { required: true, max: 200 });
    const m = await ctx.env.DB.prepare("SELECT owner_id, purpose FROM media WHERE key = ?").bind(key).first();
    if (!m || m.owner_id !== u.id || m.purpose !== 'photo') throw bad('Upload the photo first with purpose "photo"');
    const cnt = await ctx.env.DB.prepare('SELECT COUNT(*) n FROM photos WHERE user_id = ?').bind(u.id).first();
    if (cnt.n >= 6) throw bad('You can have up to 6 photos');
    const pid = id('ph_');
    await ctx.env.DB.prepare('INSERT INTO photos (id, user_id, media_key, pos, created_at) VALUES (?,?,?,?,?)').bind(pid, u.id, key, cnt.n, now()).run();
    await award(ctx.env, u.id, 'first_photo');
    return json({ id: pid, url: '/media/' + key }, 201);
  });

  r.put('/api/me/photos/order', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    if (!Array.isArray(b.ids)) throw bad('Send ids in the new order');
    const mine = await ctx.env.DB.prepare('SELECT id FROM photos WHERE user_id = ?').bind(u.id).all();
    const set = new Set(mine.results.map((x) => x.id));
    if (b.ids.length !== set.size || !b.ids.every((x) => set.has(x))) throw bad('List every one of your photo ids once');
    await ctx.env.DB.batch(b.ids.map((pid, i) => ctx.env.DB.prepare('UPDATE photos SET pos = ? WHERE id = ?').bind(i, pid)));
    return { ok: true };
  });

  r.del('/api/me/photos/:id', async (ctx) => {
    const u = await requireUser(ctx);
    const ph = await ctx.env.DB.prepare('SELECT media_key FROM photos WHERE id = ? AND user_id = ?').bind(ctx.params.id, u.id).first();
    if (!ph) throw notFound();
    await ctx.env.MEDIA.delete(ph.media_key);
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(ctx.params.id),
      ctx.env.DB.prepare('DELETE FROM media WHERE key = ?').bind(ph.media_key),
    ]);
    return { ok: true };
  });

  // Location (from the browser's geolocation), kept separate so it can update quietly.
  r.put('/api/me/location', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const lat = v.num(b.lat, 'lat', -90, 90), lng = v.num(b.lng, 'lng', -180, 180);
    if (lat === null || lng === null) throw bad('Send lat and lng');
    await ctx.env.DB.prepare('UPDATE profiles SET lat = ?, lng = ?, city = COALESCE(?, city), area = COALESCE(?, area), updated_at = ? WHERE user_id = ?')
      .bind(lat, lng, v.str(b.city, 'city', { max: 60 }), v.str(b.area, 'area', { max: 60 }), now(), u.id).run();
    return { ok: true };
  });

  // Selfie verification: upload a selfie (purpose "selfie"), a moderator approves it.
  r.post('/api/me/verify', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const key = v.str(b.media_key, 'media_key', { required: true, max: 200 });
    const m = await ctx.env.DB.prepare('SELECT owner_id, purpose FROM media WHERE key = ?').bind(key).first();
    if (!m || m.owner_id !== u.id || m.purpose !== 'selfie') throw bad('Upload the selfie first with purpose "selfie"');
    await ctx.env.DB.prepare("UPDATE profiles SET verify_status = 'pending', updated_at = ? WHERE user_id = ?").bind(now(), u.id).run();
    await ctx.env.DB.prepare("INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(id('rp_'), u.id, 'verify', u.id, 'verify', key, now()).run();
    return { ok: true, verify_status: 'pending' };
  });

  // Ask to host paid plans.
  r.post('/api/me/host', async (ctx) => {
    const u = await requireUser(ctx);
    const p = await myProfile(ctx.env, u.id);
    if (p.host_status === 'approved') return { host_status: 'approved' };
    await ctx.env.DB.prepare("UPDATE profiles SET host_status = 'pending', updated_at = ? WHERE user_id = ?").bind(now(), u.id).run();
    return { host_status: 'pending' };
  });

  r.get('/api/me/glitter', async (ctx) => {
    const u = await requireUser(ctx);
    const p = await myProfile(ctx.env, u.id);
    const hist = await ctx.env.DB.prepare('SELECT amount, reason, created_at FROM glitter_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').bind(u.id).all();
    return { glitter: p.glitter, level: levelFor(p.glitter), history: hist.results };
  });

  // Daily check-in: 1 Glitter per day.
  r.post('/api/me/checkin', async (ctx) => {
    const u = await requireUser(ctx);
    const got = await award(ctx.env, u.id, 'daily', new Date().toISOString().slice(0, 10));
    return { earned: got };
  });

  // Anyone's profile, as you're allowed to see it.
  r.get('/api/users/:id', async (ctx) => {
    const u = await requireUser(ctx);
    const target = ctx.params.id;
    if (target !== u.id && (await blockedBetween(ctx.env, u.id, target))) throw notFound('Profile not available');
    const p = await ctx.env.DB.prepare(
      "SELECT p.* FROM profiles p JOIN users us ON us.id = p.user_id WHERE p.user_id = ? AND us.status = 'active'"
    ).bind(target).first();
    if (!p) throw notFound('Profile not available');
    const me = await myProfile(ctx.env, u.id);
    const matched = target === u.id || (await isMatched(ctx.env, u.id, target));
    const photos = (await photosOf(ctx.env, [target]))[target] || [];
    const counts = await ctx.env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM follows WHERE followee_id = ?) followers,
              (SELECT COUNT(*) FROM follows WHERE follower_id = ?) following,
              (SELECT COUNT(*) FROM posts WHERE user_id = ? AND deleted = 0) posts,
              (SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?) i_follow`
    ).bind(target, target, target, u.id, target).first();
    return {
      ...publicProfile(p, photos, me, { matched, self: target === u.id }),
      matched: target !== u.id && matched,
      followers: counts.followers, following: counts.following, posts: counts.posts, i_follow: !!counts.i_follow,
    };
  });
}
