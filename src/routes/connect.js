// Discovery and matching for Unwind (dating, casual) and Connect (friends, activity),
// plus Likes you, matches, Afterglow reviews and follows.
import { json, readJson, bad, notFound, forbidden, qint } from '../lib/http.js';
import { requireUser, rateLimit } from '../lib/auth.js';
import { id, now } from '../lib/crypto.js';
import * as v from '../lib/validate.js';
import { publicProfile, photosOf, myProfile, blockedBetween, award, notify, pair, isMatched } from '../lib/core.js';
import { requirePlus } from '../lib/plus.js';

// Creates the match and its chat if both people liked each other in this mode.
async function makeMatch(env, a, b, mode) {
  const [x, y] = pair(a, b);
  const existing = await env.DB.prepare('SELECT id, status FROM matches WHERE user_a = ? AND user_b = ? AND mode = ?').bind(x, y, mode).first();
  if (existing && existing.status === 'active') return existing.id;
  const mid = existing ? existing.id : id('m_');
  const cid = id('c_');
  const t = now();
  const stmts = [];
  if (existing) stmts.push(env.DB.prepare("UPDATE matches SET status = 'active', created_at = ? WHERE id = ?").bind(t, mid));
  else stmts.push(env.DB.prepare('INSERT INTO matches (id, user_a, user_b, mode, created_at) VALUES (?,?,?,?,?)').bind(mid, x, y, mode, t));
  // One DM conversation per pair of people, whatever the mode.
  const conv = await env.DB.prepare(
    "SELECT c.id FROM conversations c JOIN conversation_members m1 ON m1.conv_id = c.id AND m1.user_id = ? JOIN conversation_members m2 ON m2.conv_id = c.id AND m2.user_id = ? WHERE c.kind = 'dm' LIMIT 1"
  ).bind(a, b).first();
  if (!conv) {
    stmts.push(
      env.DB.prepare("INSERT INTO conversations (id, kind, match_id, created_at, last_at) VALUES (?,'dm',?,?,?)").bind(cid, mid, t, t),
      env.DB.prepare('INSERT INTO conversation_members (conv_id, user_id) VALUES (?,?)').bind(cid, a),
      env.DB.prepare('INSERT INTO conversation_members (conv_id, user_id) VALUES (?,?)').bind(cid, b),
    );
  }
  await env.DB.batch(stmts);
  await Promise.all([award(env, a, 'match', mid), award(env, b, 'match', mid)]);
  const convId = conv ? conv.id : cid;
  await notify(env, a, 'match', { user_id: b, mode, match_id: mid, conv_id: convId });
  await notify(env, b, 'match', { user_id: a, mode, match_id: mid, conv_id: convId });
  return mid;
}

async function cards(env, me, rows, mode) {
  const ph = await photosOf(env, rows.map((r) => r.user_id));
  return rows.map((p) => ({
    ...publicProfile(p, ph[p.user_id] || [], me),
    liked_you: !!p.liked_you, // only revealed in Likes you, never on the deck
  })).map((c) => { if (mode) delete c.liked_you; return c; });
}

export function connectRoutes(r) {
  // The swipe deck. mode = dating | casual (Unwind) or friends | activity (Connect).
  r.get('/api/discover', async (ctx) => {
    const u = await requirePlus(ctx);
    const mode = v.oneOf(ctx.url.searchParams.get('mode') || 'friends', 'mode', v.MODES, { required: true });
    const limit = qint(ctx.url, 'limit', 20, 1, 50);
    const me = await myProfile(ctx.env, u.id);
    const myLooking = v.J(me.looking_for, []);
    if (v.isUnwind(mode) && !myLooking.includes(mode)) {
      return { mode, people: [], needs_opt_in: true, message: `Turn on "${mode === 'casual' ? 'Something casual' : 'Dating'}" in your profile to see people here.` };
    }

    const showMe = v.J(me.show_me, []);
    const conds = [
      "us.status = 'active'", 'p.user_id != ?',
      // they want this mode too
      "EXISTS (SELECT 1 FROM json_each(p.looking_for) WHERE value = ?)",
      'NOT EXISTS (SELECT 1 FROM likes l WHERE l.from_id = ? AND l.to_id = p.user_id AND l.mode = ?)',
      'NOT EXISTS (SELECT 1 FROM passes x WHERE x.from_id = ? AND x.to_id = p.user_id AND x.mode = ?)',
      'NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = p.user_id) OR (b.blocker_id = p.user_id AND b.blocked_id = ?))',
      // hide-from-contacts, both directions
      "NOT (p.hide_contacts = 1 AND EXISTS (SELECT 1 FROM contact_hashes ch WHERE ch.user_id = p.user_id AND ch.phone_hash = ?))",
      "NOT (? = 1 AND EXISTS (SELECT 1 FROM contact_hashes ch WHERE ch.user_id = ? AND ch.phone_hash = us.phone_hash))",
      // incognito people only appear to those they've liked
      'NOT (p.incognito = 1 AND NOT EXISTS (SELECT 1 FROM likes l2 WHERE l2.from_id = p.user_id AND l2.to_id = ?))',
    ];
    const myUser = await ctx.env.DB.prepare('SELECT phone_hash FROM users WHERE id = ?').bind(u.id).first();
    const args = [u.id, mode, u.id, mode, u.id, mode, u.id, u.id, myUser.phone_hash || '-', me.hide_contacts, u.id, u.id];

    if (v.isUnwind(mode)) {
      // already matched in Unwind? don't show again
      conds.push("NOT EXISTS (SELECT 1 FROM matches mt WHERE mt.status = 'active' AND mt.mode IN ('dating','casual') AND ((mt.user_a = ? AND mt.user_b = p.user_id) OR (mt.user_b = ? AND mt.user_a = p.user_id)))");
      args.push(u.id, u.id);
      // their gender is in my show_me, and my gender is in theirs
      if (showMe.length) { conds.push(`p.gender IN (${showMe.map(() => '?').join(',')})`); args.push(...showMe); }
      conds.push("(json_array_length(p.show_me) = 0 OR EXISTS (SELECT 1 FROM json_each(p.show_me) WHERE value = ?))");
      args.push(me.gender);
    }
    // ages, both ways
    const year = new Date().getUTCFullYear();
    conds.push("(? - CAST(substr(p.dob,1,4) AS INTEGER)) BETWEEN ? AND ?");
    args.push(year, me.age_min - 1, me.age_max + 1);
    if (v.isUnwind(mode)) {
      const myAge = v.ageFromDob(me.dob);
      conds.push('? BETWEEN p.age_min AND p.age_max');
      args.push(myAge);
    }
    // rough distance box, exact distance checked below
    if (me.lat !== null && me.lng !== null) {
      const dLat = me.max_km / 111, dLng = me.max_km / (111 * Math.max(0.2, Math.cos((me.lat * Math.PI) / 180)));
      conds.push('(p.lat IS NULL OR (p.lat BETWEEN ? AND ? AND p.lng BETWEEN ? AND ?))');
      args.push(me.lat - dLat, me.lat + dLat, me.lng - dLng, me.lng + dLng);
    } else if (me.city) {
      conds.push('(p.city = ? COLLATE NOCASE OR p.city IS NULL)');
      args.push(me.city);
    }

    const rows = await ctx.env.DB.prepare(
      `SELECT p.* FROM profiles p JOIN users us ON us.id = p.user_id
        WHERE ${conds.join(' AND ')}
        ORDER BY p.verified DESC, us.last_seen DESC LIMIT ?`
    ).bind(...args, limit * 2).all();

    let people = await cards(ctx.env, me, rows.results, mode);
    people = people.filter((c) => c.distance_km === null || c.distance_km <= me.max_km).slice(0, limit);
    return { mode, people };
  });

  // Like someone (Unwind) or send a request (Connect). Mutual = match.
  r.post('/api/likes', async (ctx) => {
    const u = await requirePlus(ctx);
    await rateLimit(ctx.env, 'like:' + u.id, 300, 86400e3);
    const b = await readJson(ctx.req);
    const to = v.str(b.to, 'to', { required: true, max: 64 });
    const mode = v.oneOf(b.mode, 'mode', v.MODES, { required: true });
    if (to === u.id) throw bad("You can't like yourself (we get it though)");
    const comment = v.str(b.comment, 'comment', { max: 200 });
    const crush = b.crush ? 1 : 0;
    if (crush && mode !== 'dating') throw bad('Crushes are for Dating');

    const target = await ctx.env.DB.prepare("SELECT p.looking_for FROM profiles p JOIN users us ON us.id = p.user_id WHERE p.user_id = ? AND us.status = 'active'").bind(to).first();
    if (!target) throw notFound('Profile not available');
    if (await blockedBetween(ctx.env, u.id, to)) throw notFound('Profile not available');
    if (!v.J(target.looking_for, []).includes(mode)) throw bad('They are not looking for this right now');
    if (v.isUnwind(mode)) {
      const me = await myProfile(ctx.env, u.id);
      if (!v.J(me.looking_for, []).includes(mode)) throw bad(`Turn on ${mode} in your profile first`);
    }
    if (crush) {
      const today = new Date().toISOString().slice(0, 10);
      await rateLimit(ctx.env, `crush:${u.id}:${today}`, 1, 86400e3);
    }

    await ctx.env.DB.prepare('INSERT OR REPLACE INTO likes (from_id, to_id, mode, comment, crush, created_at) VALUES (?,?,?,?,?,?)')
      .bind(u.id, to, mode, comment, crush, now()).run();
    await ctx.env.DB.prepare('DELETE FROM passes WHERE from_id = ? AND to_id = ? AND mode = ?').bind(u.id, to, mode).run();

    const back = await ctx.env.DB.prepare('SELECT 1 FROM likes WHERE from_id = ? AND to_id = ? AND mode = ?').bind(to, u.id, mode).first();
    if (back) {
      const mid = await makeMatch(ctx.env, u.id, to, mode);
      const conv = await ctx.env.DB.prepare(
        "SELECT c.id FROM conversations c JOIN conversation_members m1 ON m1.conv_id = c.id AND m1.user_id = ? JOIN conversation_members m2 ON m2.conv_id = c.id AND m2.user_id = ? WHERE c.kind = 'dm' LIMIT 1"
      ).bind(u.id, to).first();
      return { matched: true, match_id: mid, conv_id: conv && conv.id };
    }
    await notify(ctx.env, to, v.isUnwind(mode) ? 'like' : 'request', { mode, crush: !!crush });
    return { matched: false };
  });

  r.post('/api/passes', async (ctx) => {
    const u = await requirePlus(ctx);
    const b = await readJson(ctx.req);
    const to = v.str(b.to, 'to', { required: true, max: 64 });
    const mode = v.oneOf(b.mode, 'mode', v.MODES, { required: true });
    await ctx.env.DB.prepare('INSERT OR REPLACE INTO passes (from_id, to_id, mode, created_at) VALUES (?,?,?,?)').bind(u.id, to, mode, now()).run();
    return { ok: true };
  });

  // Undo the last pass or like in a mode (if it didn't make a match).
  r.post('/api/discover/undo', async (ctx) => {
    const u = await requirePlus(ctx);
    const b = await readJson(ctx.req);
    const mode = v.oneOf(b.mode, 'mode', v.MODES, { required: true });
    const lp = await ctx.env.DB.prepare('SELECT to_id, created_at FROM passes WHERE from_id = ? AND mode = ? ORDER BY created_at DESC LIMIT 1').bind(u.id, mode).first();
    const ll = await ctx.env.DB.prepare('SELECT to_id, created_at FROM likes WHERE from_id = ? AND mode = ? ORDER BY created_at DESC LIMIT 1').bind(u.id, mode).first();
    const last = [lp && { ...lp, k: 'pass' }, ll && { ...ll, k: 'like' }].filter(Boolean).sort((a, b) => b.created_at - a.created_at)[0];
    if (!last) return { undone: null };
    if (last.k === 'like' && (await isMatched(ctx.env, u.id, last.to_id))) return { undone: null, message: "You've already matched" };
    await ctx.env.DB.prepare(`DELETE FROM ${last.k === 'pass' ? 'passes' : 'likes'} WHERE from_id = ? AND to_id = ? AND mode = ?`).bind(u.id, last.to_id, mode).run();
    return { undone: { user_id: last.to_id, was: last.k } };
  });

  // Likes you: people who liked you (Unwind) or sent a request (Connect) and you haven't answered.
  r.get('/api/likes/incoming', async (ctx) => {
    const u = await requirePlus(ctx);
    const scope = ctx.url.searchParams.get('scope') === 'connect' ? ['friends', 'activity'] : ['dating', 'casual'];
    const me = await myProfile(ctx.env, u.id);
    const rows = await ctx.env.DB.prepare(
      `SELECT p.*, l.mode AS like_mode, l.comment AS like_comment, l.crush AS like_crush, l.created_at AS liked_at
         FROM likes l JOIN profiles p ON p.user_id = l.from_id JOIN users us ON us.id = l.from_id
        WHERE l.to_id = ? AND l.mode IN (${scope.map(() => '?').join(',')}) AND us.status = 'active'
          AND NOT EXISTS (SELECT 1 FROM likes x WHERE x.from_id = ? AND x.to_id = l.from_id AND x.mode = l.mode)
          AND NOT EXISTS (SELECT 1 FROM passes x WHERE x.from_id = ? AND x.to_id = l.from_id AND x.mode = l.mode)
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = l.from_id) OR (b.blocker_id = l.from_id AND b.blocked_id = ?))
        ORDER BY l.crush DESC, l.created_at DESC LIMIT 100`
    ).bind(u.id, ...scope, u.id, u.id, u.id, u.id).all();
    const ph = await photosOf(ctx.env, rows.results.map((x) => x.user_id));
    return {
      people: rows.results.map((p) => ({
        ...publicProfile(p, ph[p.user_id] || [], me),
        mode: p.like_mode, comment: p.like_comment, crush: !!p.like_crush, liked_at: p.liked_at,
      })),
    };
  });

  // Accept from Likes you = like back. Decline = pass (they're never told).
  r.post('/api/likes/incoming/:userId/accept', async (ctx) => {
    const u = await requirePlus(ctx);
    const from = ctx.params.userId;
    const like = await ctx.env.DB.prepare('SELECT mode FROM likes WHERE from_id = ? AND to_id = ? ORDER BY created_at DESC LIMIT 1').bind(from, u.id).first();
    if (!like) throw notFound('That like has gone');
    if (await blockedBetween(ctx.env, u.id, from)) throw notFound('Profile not available');
    await ctx.env.DB.prepare('INSERT OR REPLACE INTO likes (from_id, to_id, mode, created_at) VALUES (?,?,?,?)').bind(u.id, from, like.mode, now()).run();
    const mid = await makeMatch(ctx.env, u.id, from, like.mode);
    const conv = await ctx.env.DB.prepare(
      "SELECT c.id FROM conversations c JOIN conversation_members m1 ON m1.conv_id = c.id AND m1.user_id = ? JOIN conversation_members m2 ON m2.conv_id = c.id AND m2.user_id = ? WHERE c.kind = 'dm' LIMIT 1"
    ).bind(u.id, from).first();
    return { matched: true, match_id: mid, mode: like.mode, conv_id: conv && conv.id };
  });
  r.post('/api/likes/incoming/:userId/decline', async (ctx) => {
    const u = await requirePlus(ctx);
    const from = ctx.params.userId;
    const likes = await ctx.env.DB.prepare('SELECT mode FROM likes WHERE from_id = ? AND to_id = ?').bind(from, u.id).all();
    if (!likes.results.length) throw notFound('That like has gone');
    await ctx.env.DB.batch(likes.results.map((l) => ctx.env.DB.prepare('INSERT OR REPLACE INTO passes (from_id, to_id, mode, created_at) VALUES (?,?,?,?)').bind(u.id, from, l.mode, now())));
    return { ok: true };
  });

  // All my matches / connections.
  r.get('/api/matches', async (ctx) => {
    const u = await requireUser(ctx);
    const scope = ctx.url.searchParams.get('scope'); // unwind | connect | (all)
    const modes = scope === 'unwind' ? ['dating', 'casual'] : scope === 'connect' ? ['friends', 'activity'] : v.MODES;
    const me = await myProfile(ctx.env, u.id);
    const rows = await ctx.env.DB.prepare(
      `SELECT m.id AS match_id, m.mode, m.created_at AS matched_at, p.*
         FROM matches m JOIN profiles p ON p.user_id = CASE WHEN m.user_a = ? THEN m.user_b ELSE m.user_a END
         JOIN users us ON us.id = p.user_id
        WHERE (m.user_a = ? OR m.user_b = ?) AND m.status = 'active' AND us.status = 'active'
          AND m.mode IN (${modes.map(() => '?').join(',')})
        ORDER BY m.created_at DESC LIMIT 200`
    ).bind(u.id, u.id, u.id, ...modes).all();
    const ph = await photosOf(ctx.env, rows.results.map((x) => x.user_id));
    return {
      matches: rows.results.map((p) => ({
        match_id: p.match_id, mode: p.mode, matched_at: p.matched_at,
        person: publicProfile(p, ph[p.user_id] || [], me, { matched: true }),
      })),
    };
  });

  // Unmatch: ends the match and hides the chat for both.
  r.del('/api/matches/:id', async (ctx) => {
    const u = await requireUser(ctx);
    const m = await ctx.env.DB.prepare('SELECT * FROM matches WHERE id = ?').bind(ctx.params.id).first();
    if (!m || (m.user_a !== u.id && m.user_b !== u.id)) throw notFound();
    const other = m.user_a === u.id ? m.user_b : m.user_a;
    const stillLinked = await ctx.env.DB.prepare("SELECT COUNT(*) n FROM matches WHERE user_a = ? AND user_b = ? AND status = 'active' AND id != ?").bind(m.user_a, m.user_b, m.id).first();
    const stmts = [
      ctx.env.DB.prepare("UPDATE matches SET status = 'ended' WHERE id = ?").bind(m.id),
      ctx.env.DB.prepare('DELETE FROM likes WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND mode = ?').bind(u.id, other, other, u.id, m.mode),
      ctx.env.DB.prepare('INSERT OR REPLACE INTO passes (from_id, to_id, mode, created_at) VALUES (?,?,?,?)').bind(u.id, other, m.mode, now()),
    ];
    if (!stillLinked.n) {
      stmts.push(ctx.env.DB.prepare(
        "DELETE FROM conversation_members WHERE conv_id IN (SELECT c.id FROM conversations c JOIN conversation_members a ON a.conv_id = c.id AND a.user_id = ? JOIN conversation_members b ON b.conv_id = c.id AND b.user_id = ? WHERE c.kind = 'dm')"
      ).bind(u.id, other));
    }
    await ctx.env.DB.batch(stmts);
    return { ok: true };
  });

  // Afterglow: review people you've connected with. Reviews are private.
  r.get('/api/afterglow', async (ctx) => {
    const u = await requirePlus(ctx);
    const me = await myProfile(ctx.env, u.id);
    const rows = await ctx.env.DB.prepare(
      `SELECT m.id AS match_id, m.mode, m.created_at AS matched_at, rv.stars, rv.tags AS rv_tags, rv.created_at AS reviewed_at, p.*
         FROM matches m JOIN profiles p ON p.user_id = CASE WHEN m.user_a = ? THEN m.user_b ELSE m.user_a END
         LEFT JOIN reviews rv ON rv.author_id = ? AND rv.subject_id = p.user_id
        WHERE (m.user_a = ? OR m.user_b = ?) AND m.mode IN ('dating','casual')
        ORDER BY (rv.id IS NULL) DESC, m.created_at DESC LIMIT 100`
    ).bind(u.id, u.id, u.id, u.id).all();
    const ph = await photosOf(ctx.env, rows.results.map((x) => x.user_id));
    const seen = new Set();
    return {
      tags: v.OPTIONS.afterglow_tags,
      people: rows.results.filter((p) => !seen.has(p.user_id) && seen.add(p.user_id)).map((p) => ({
        match_id: p.match_id, mode: p.mode, matched_at: p.matched_at,
        person: publicProfile(p, ph[p.user_id] || [], me, { matched: true }),
        review: p.stars ? { stars: p.stars, tags: v.J(p.rv_tags, []), at: p.reviewed_at } : null,
      })),
    };
  });

  r.post('/api/afterglow', async (ctx) => {
    const u = await requirePlus(ctx);
    const b = await readJson(ctx.req);
    const subject = v.str(b.user_id, 'user_id', { required: true, max: 64 });
    const stars = v.int(b.stars, 'stars', 1, 5, { required: true });
    const tagList = v.manyOf(b.tags, 'tags', v.OPTIONS.afterglow_tags);
    const note = v.str(b.note, 'note', { max: 300 });
    const [x, y] = pair(u.id, subject);
    const m = await ctx.env.DB.prepare("SELECT id FROM matches WHERE user_a = ? AND user_b = ? ORDER BY created_at DESC LIMIT 1").bind(x, y).first();
    if (!m) throw forbidden('You can only review people you have connected with');
    await ctx.env.DB.prepare(
      `INSERT INTO reviews (id, author_id, subject_id, match_id, stars, tags, note, created_at) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(author_id, subject_id) DO UPDATE SET stars = excluded.stars, tags = excluded.tags, note = excluded.note, created_at = excluded.created_at`
    ).bind(id('rv_'), u.id, subject, m.id, stars, JSON.stringify(tagList), note, now()).run();
    const earned = await award(ctx.env, u.id, 'afterglow', subject);
    // Very low ratings go to the safety team automatically.
    if (stars === 1) {
      await ctx.env.DB.prepare('INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details, created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(id('rp_'), u.id, 'user', subject, 'afterglow_low', note, now()).run();
    }
    return { ok: true, earned };
  });

  // Follows (for the Home feed and profiles).
  r.post('/api/follows/:userId', async (ctx) => {
    const u = await requireUser(ctx);
    const to = ctx.params.userId;
    if (to === u.id) throw bad("You can't follow yourself");
    if (await blockedBetween(ctx.env, u.id, to)) throw notFound('Profile not available');
    const ex = await ctx.env.DB.prepare("SELECT 1 FROM users WHERE id = ? AND status = 'active'").bind(to).first();
    if (!ex) throw notFound('Profile not available');
    const r2 = await ctx.env.DB.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?,?,?)').bind(u.id, to, now()).run();
    if (r2.meta.changes) await notify(ctx.env, to, 'follow', { user_id: u.id });
    return { following: true };
  });
  r.del('/api/follows/:userId', async (ctx) => {
    const u = await requireUser(ctx);
    await ctx.env.DB.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').bind(u.id, ctx.params.userId).run();
    return { following: false };
  });
  r.get('/api/users/:id/followers', async (ctx) => listFollows(ctx, 'followers'));
  r.get('/api/users/:id/following', async (ctx) => listFollows(ctx, 'following'));

  // Search people by name or username (closeted people are found only by alias).
  r.get('/api/search/people', async (ctx) => {
    const u = await requireUser(ctx);
    const q = v.str(ctx.url.searchParams.get('q'), 'q', { min: 2, max: 40, required: true }).toLowerCase();
    const me = await myProfile(ctx.env, u.id);
    const like = '%' + q.replace(/[%_]/g, '') + '%';
    const rows = await ctx.env.DB.prepare(
      `SELECT p.* FROM profiles p JOIN users us ON us.id = p.user_id
        WHERE us.status = 'active' AND p.user_id != ?
          AND ((p.visibility = 'out' AND (lower(p.name) LIKE ? OR p.username LIKE ?)) OR (p.visibility = 'closeted' AND lower(p.alias) LIKE ?))
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = p.user_id) OR (b.blocker_id = p.user_id AND b.blocked_id = ?))
        LIMIT 30`
    ).bind(u.id, like, like, like, u.id, u.id).all();
    const ph = await photosOf(ctx.env, rows.results.map((x) => x.user_id));
    return { people: rows.results.map((p) => publicProfile(p, ph[p.user_id] || [], me)) };
  });
}

async function listFollows(ctx, which) {
  const u = await requireUser(ctx);
  const target = ctx.params.id;
  if (target !== u.id && (await blockedBetween(ctx.env, u.id, target))) throw notFound();
  const me = await myProfile(ctx.env, u.id);
  const q = which === 'followers'
    ? 'SELECT p.* FROM follows f JOIN profiles p ON p.user_id = f.follower_id JOIN users us ON us.id = p.user_id WHERE f.followee_id = ? AND us.status = \'active\' ORDER BY f.created_at DESC LIMIT 200'
    : 'SELECT p.* FROM follows f JOIN profiles p ON p.user_id = f.followee_id JOIN users us ON us.id = p.user_id WHERE f.follower_id = ? AND us.status = \'active\' ORDER BY f.created_at DESC LIMIT 200';
  const rows = await ctx.env.DB.prepare(q).bind(target).all();
  const ph = await photosOf(ctx.env, rows.results.map((x) => x.user_id));
  return { people: rows.results.map((p) => publicProfile(p, ph[p.user_id] || [], me)) };
}
