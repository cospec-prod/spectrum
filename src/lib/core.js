// Shared app logic: Glitter, levels, notifications, blocking, public profile shape.
import { id, now } from './crypto.js';
import { J, ageFromDob } from './validate.js';

export const LEVELS = [
  { key: 'fresh', name: 'Fresh Face', at: 0 },
  { key: 'star', name: 'Star', at: 100 },
  { key: 'statement', name: 'Statement', at: 250 },
  { key: 'legendary', name: 'Legendary', at: 500 },
  { key: 'icon', name: 'Icon', at: 1000 },
];
export function levelFor(g) {
  let cur = LEVELS[0];
  for (const l of LEVELS) if (g >= l.at) cur = l;
  const next = LEVELS[LEVELS.indexOf(cur) + 1] || null;
  return { ...cur, next: next ? { name: next.name, at: next.at, need: next.at - g } : null };
}

// Glitter is earned, never bought. `ref` makes each reward happen only once.
export const REWARDS = {
  profile_complete: 20, first_photo: 5, verified: 25, match: 5, first_message: 2,
  booking: 10, hosted_plan: 15, afterglow: 5, post: 2, reel: 3, space_created: 5, daily: 1,
};
export async function award(env, userId, reason, ref = '') {
  const amount = REWARDS[reason];
  if (!amount) return 0;
  const r = await env.DB.prepare('INSERT OR IGNORE INTO glitter_ledger (id, user_id, amount, reason, ref, created_at) VALUES (?,?,?,?,?,?)')
    .bind(id('gl_'), userId, amount, reason, ref, now()).run();
  if (!r.meta.changes) return 0;
  await env.DB.prepare('UPDATE profiles SET glitter = glitter + ? WHERE user_id = ?').bind(amount, userId).run();
  return amount;
}

export async function notify(env, userId, type, data = {}) {
  await env.DB.prepare('INSERT INTO notifications (id, user_id, type, data, created_at) VALUES (?,?,?,?,?)')
    .bind(id('nt_'), userId, type, JSON.stringify(data), now()).run();
}

// True if either person blocked the other.
export async function blockedBetween(env, a, b) {
  const r = await env.DB.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1')
    .bind(a, b, b, a).first();
  return !!r;
}

export const pair = (a, b) => (a < b ? [a, b] : [b, a]);

export async function isMatched(env, a, b) {
  const [x, y] = pair(a, b);
  const r = await env.DB.prepare("SELECT 1 FROM matches WHERE user_a = ? AND user_b = ? AND status = 'active' LIMIT 1").bind(x, y).first();
  return !!r;
}

export function distanceKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined)) return null;
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)) * 10) / 10;
}

export const mediaUrl = (key) => (key ? '/media/' + key : null);

// How someone else sees a profile. Closeted people show their alias and no
// photos until you've matched; hidden fields stay hidden.
export function publicProfile(p, photos, viewer, { matched = false, self = false } = {}) {
  const closeted = p.visibility === 'closeted' && !matched && !self;
  const age = ageFromDob(p.dob);
  return {
    id: p.user_id,
    name: closeted ? (p.alias || 'Someone') : p.name,
    username: closeted ? null : p.username,
    closeted: p.visibility === 'closeted',
    photos_locked: closeted,
    photos: closeted ? [] : photos.map((ph) => ({ id: ph.id, url: mediaUrl(ph.media_key) })),
    photo_count: photos.length,
    age: p.show_age || self ? age : null,
    city: p.city, area: closeted ? null : p.area,
    distance_km: viewer && p.show_distance ? distanceKm(viewer.lat, viewer.lng, p.lat, p.lng) : null,
    gender: p.gender === 'Other' ? p.gender_custom || 'Other' : p.gender,
    pronouns: p.pronouns, orientation: p.orientation,
    out_years: p.out_since ? Math.max(0, new Date().getUTCFullYear() - p.out_since) : null,
    out_to: p.out_to,
    rel_status: p.rel_status, rel_style: p.rel_style,
    looking_for: J(p.looking_for, []),
    height_cm: p.height_cm, languages: J(p.languages, []),
    education: p.education, job_title: closeted ? null : p.job_title, company: closeted ? null : p.company,
    religion: p.religion, diet: p.diet, drinking: p.drinking, smoking: p.smoking, workout: p.workout,
    pets: p.pets, kids: p.kids, zodiac: p.zodiac, personality: p.personality,
    bio: p.bio, prompts: J(p.prompts, []), interests: J(p.interests, []), activities: J(p.activities, []),
    house: p.house, instagram: closeted ? null : p.instagram,
    verified: !!p.verified,
    glitter: p.glitter, level: levelFor(p.glitter).name,
  };
}

export async function photosOf(env, userIds) {
  if (!userIds.length) return {};
  const ph = await env.DB.prepare(`SELECT id, user_id, media_key FROM photos WHERE user_id IN (${userIds.map(() => '?').join(',')}) ORDER BY pos, created_at`)
    .bind(...userIds).all();
  const out = {};
  for (const r of ph.results) (out[r.user_id] ||= []).push(r);
  return out;
}

export async function myProfile(env, userId) {
  return env.DB.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(userId).first();
}
