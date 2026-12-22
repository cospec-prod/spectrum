// Real: plans (events), bookings and payments.
import { json, readJson, bad, notFound, forbidden, conflict, qint, HttpError } from '../lib/http.js';
import { requireUser, rateLimit } from '../lib/auth.js';
import { id, now } from '../lib/crypto.js';
import * as v from '../lib/validate.js';
import { award, notify, mediaUrl, levelFor, myProfile, distanceKm } from '../lib/core.js';
import { requirePlus } from '../lib/plus.js';
import { startPayment, checkoutSignatureOk, webhookSignatureOk, markPaid, paymentsReady } from '../lib/payments.js';

const SEATS_TAKEN = "(SELECT COALESCE(SUM(qty),0) FROM bookings bk WHERE bk.plan_id = pl.id AND (bk.status = 'confirmed' OR (bk.status = 'pending' AND bk.created_at > ?)))";
const PENDING_HOLD = 20 * 60e3; // unpaid bookings hold seats for 20 minutes

function shapePlan(x, me, { full = false } = {}) {
  const closeted = x.h_vis === 'closeted';
  return {
    id: x.id, title: x.title, category: x.category, description: x.description,
    starts_at: x.starts_at, ends_at: x.ends_at, place: x.place, city: x.city, online: !!x.online,
    address: full && (x.my_booking_status === 'confirmed' || x.host_id === me.user_id) ? x.address : null,
    distance_km: me ? distanceKm(me.lat, me.lng, x.lat, x.lng) : null,
    price: x.price, price_rupees: x.price / 100, capacity: x.capacity,
    going: x.taken, spots_left: x.capacity ? Math.max(0, x.capacity - x.taken) : null,
    cover_url: mediaUrl(x.cover_key), status: x.status,
    host: { id: x.host_id, name: closeted ? x.h_alias || 'Host' : x.h_name, verified: !!x.h_verified, level: levelFor(x.h_glitter || 0).name },
    my_booking: x.my_booking_id ? { id: x.my_booking_id, status: x.my_booking_status, qty: x.my_booking_qty } : null,
  };
}

const PLAN_SELECT = `SELECT pl.*, ${SEATS_TAKEN} AS taken,
   hp.name AS h_name, hp.alias AS h_alias, hp.visibility AS h_vis, hp.verified AS h_verified, hp.glitter AS h_glitter,
   mb.id AS my_booking_id, mb.status AS my_booking_status, mb.qty AS my_booking_qty
 FROM plans pl JOIN profiles hp ON hp.user_id = pl.host_id
 LEFT JOIN bookings mb ON mb.id = (SELECT id FROM bookings b2 WHERE b2.plan_id = pl.id AND b2.user_id = ? AND b2.status != 'cancelled' ORDER BY created_at DESC LIMIT 1)`;

function parsePlan(b, { partial = false } = {}) {
  const has = (k) => !partial || k in b;
  const o = {};
  if (has('title')) o.title = v.str(b.title, 'title', { min: 3, max: 80, required: true });
  if (has('category')) o.category = v.oneOf(b.category, 'category', v.OPTIONS.plan_categories, { required: true });
  if (has('description')) o.description = v.str(b.description, 'description', { max: 2000 });
  if (has('starts_at')) {
    o.starts_at = v.int(b.starts_at, 'starts_at', 0, 9e15, { required: true });
    if (o.starts_at < now() - 3600e3) throw bad('Start time is in the past', { field: 'starts_at' });
  }
  if (has('ends_at')) o.ends_at = v.int(b.ends_at, 'ends_at', 0, 9e15);
  if (has('place')) o.place = v.str(b.place, 'place', { max: 100 });
  if (has('address')) o.address = v.str(b.address, 'address', { max: 300 });
  if (has('city')) o.city = v.str(b.city, 'city', { max: 60 });
  if (has('lat')) o.lat = v.num(b.lat, 'lat', -90, 90);
  if (has('lng')) o.lng = v.num(b.lng, 'lng', -180, 180);
  if (has('online')) o.online = v.bool(b.online);
  if (has('price')) o.price = v.int(b.price ?? 0, 'price (paise)', 0, 10000000) ?? 0;
  if (has('capacity')) o.capacity = v.int(b.capacity, 'capacity', 1, 100000);
  if (has('cover_key')) o.cover_key = v.str(b.cover_key, 'cover_key', { max: 200 });
  if (o.ends_at && o.starts_at && o.ends_at < o.starts_at) throw bad('End time is before start time', { field: 'ends_at' });
  return o;
}

export function realRoutes(r) {
  // Upcoming plans. ?category=&city=&free=1&q=&before=
  r.get('/api/plans', async (ctx) => {
    const u = await requirePlus(ctx);
    const me = await myProfile(ctx.env, u.id);
    const url = ctx.url;
    const t = now();
    const conds = ["pl.status = 'live'", 'COALESCE(pl.ends_at, pl.starts_at + 4*3600000) > ?',
      'NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = pl.host_id) OR (b.blocker_id = pl.host_id AND b.blocked_id = ?))'];
    const args = [t, u.id, u.id];
    const cat = url.searchParams.get('category');
    if (cat) { conds.push('pl.category = ?'); args.push(v.oneOf(cat, 'category', v.OPTIONS.plan_categories)); }
    const city = url.searchParams.get('city');
    if (city) { conds.push('(pl.city = ? COLLATE NOCASE OR pl.online = 1)'); args.push(city); }
    if (url.searchParams.get('free') === '1') conds.push('pl.price = 0');
    const q = url.searchParams.get('q');
    if (q) { conds.push('(pl.title LIKE ? OR pl.description LIKE ?)'); const l = '%' + q.slice(0, 40).replace(/[%_]/g, '') + '%'; args.push(l, l); }
    const after = qint(url, 'after', 0, 0, 9e15);
    if (after) { conds.push('pl.starts_at > ?'); args.push(after); }
    const limit = qint(url, 'limit', 20, 1, 50);
    const rows = await ctx.env.DB.prepare(`${PLAN_SELECT} WHERE ${conds.join(' AND ')} ORDER BY pl.starts_at ASC LIMIT ?`)
      .bind(t - PENDING_HOLD, u.id, ...args, limit).all();
    const plans = rows.results.map((x) => shapePlan(x, me));
    return { plans, next_after: plans.length === limit ? plans[plans.length - 1].starts_at : null, categories: v.OPTIONS.plan_categories };
  });

  r.get('/api/plans/:id', async (ctx) => {
    const u = await requireUser(ctx);
    const me = await myProfile(ctx.env, u.id);
    const x = await ctx.env.DB.prepare(`${PLAN_SELECT} WHERE pl.id = ?`).bind(now() - PENDING_HOLD, u.id, ctx.params.id).first();
    if (!x) throw notFound('Plan not found');
    // Without Plus you can still open plans you host or have booked.
    if (x.host_id !== u.id && !x.my_booking_id) requirePlus(ctx);
    return shapePlan(x, me, { full: true });
  });

  r.post('/api/plans', async (ctx) => {
    const u = await requirePlus(ctx);
    await rateLimit(ctx.env, 'plan:' + u.id, 10, 86400e3);
    const b = await readJson(ctx.req);
    const o = parsePlan(b);
    const me = await myProfile(ctx.env, u.id);
    if (o.price > 0 && me.host_status !== 'approved') throw forbidden('Paid plans need an approved host account. Apply from your profile.');
    if (o.cover_key) {
      const m = await ctx.env.DB.prepare('SELECT owner_id, purpose FROM media WHERE key = ?').bind(o.cover_key).first();
      if (!m || m.owner_id !== u.id || m.purpose !== 'plan') throw bad('Upload the cover first with purpose "plan"');
    }
    const pid = id('pl_');
    const cols = { id: pid, host_id: u.id, created_at: now(), city: o.city || me.city, ...o };
    const k = Object.keys(cols);
    await ctx.env.DB.prepare(`INSERT INTO plans (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).bind(...k.map((x) => cols[x])).run();
    await award(ctx.env, u.id, 'hosted_plan', pid);
    return json({ id: pid }, 201);
  });

  r.patch('/api/plans/:id', async (ctx) => {
    const u = await requireUser(ctx);
    const pl = await ctx.env.DB.prepare('SELECT host_id, price FROM plans WHERE id = ?').bind(ctx.params.id).first();
    if (!pl) throw notFound();
    if (pl.host_id !== u.id && u.role !== 'admin') throw forbidden();
    const o = parsePlan(await readJson(ctx.req), { partial: true });
    if ('price' in o && o.price !== pl.price) {
      const sold = await ctx.env.DB.prepare("SELECT 1 FROM bookings WHERE plan_id = ? AND status != 'cancelled' LIMIT 1").bind(ctx.params.id).first();
      if (sold) throw conflict("You can't change the price after people have booked");
    }
    const k = Object.keys(o);
    if (k.length) await ctx.env.DB.prepare(`UPDATE plans SET ${k.map((x) => x + ' = ?').join(', ')} WHERE id = ?`).bind(...k.map((x) => o[x]), ctx.params.id).run();
    return { ok: true };
  });

  // Host cancels: everyone booked is told. Paid refunds are handled by the team.
  r.post('/api/plans/:id/cancel', async (ctx) => {
    const u = await requireUser(ctx);
    const pl = await ctx.env.DB.prepare('SELECT host_id, title, price FROM plans WHERE id = ?').bind(ctx.params.id).first();
    if (!pl) throw notFound();
    if (pl.host_id !== u.id && u.role !== 'admin') throw forbidden();
    const booked = await ctx.env.DB.prepare("SELECT id, user_id FROM bookings WHERE plan_id = ? AND status != 'cancelled'").bind(ctx.params.id).all();
    await ctx.env.DB.batch([
      ctx.env.DB.prepare("UPDATE plans SET status = 'cancelled' WHERE id = ?").bind(ctx.params.id),
      ctx.env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE plan_id = ?").bind(ctx.params.id),
    ]);
    for (const bk of booked.results) await notify(ctx.env, bk.user_id, 'plan_cancelled', { plan_id: ctx.params.id, title: pl.title, refund: pl.price > 0 });
    return { ok: true, notified: booked.results.length };
  });

  // Who's coming (host only).
  r.get('/api/plans/:id/guests', async (ctx) => {
    const u = await requireUser(ctx);
    const pl = await ctx.env.DB.prepare('SELECT host_id FROM plans WHERE id = ?').bind(ctx.params.id).first();
    if (!pl) throw notFound();
    if (pl.host_id !== u.id && u.role !== 'admin') throw forbidden('Only the host can see the guest list');
    const rows = await ctx.env.DB.prepare(
      `SELECT b.id, b.qty, b.status, b.created_at, b.user_id, CASE WHEN p.visibility = 'closeted' THEN COALESCE(p.alias,'Guest') ELSE p.name END AS name
         FROM bookings b JOIN profiles p ON p.user_id = b.user_id WHERE b.plan_id = ? AND b.status = 'confirmed' ORDER BY b.created_at`
    ).bind(ctx.params.id).all();
    return { guests: rows.results, total: rows.results.reduce((s, g) => s + g.qty, 0) };
  });

  // Book. Free plans confirm straight away; paid ones return Razorpay checkout details.
  r.post('/api/plans/:id/book', async (ctx) => {
    const u = await requirePlus(ctx);
    await rateLimit(ctx.env, 'book:' + u.id, 30, 3600e3);
    const b = await readJson(ctx.req);
    const qty = v.int(b.qty ?? 1, 'qty', 1, 6);
    const t = now();
    const pl = await ctx.env.DB.prepare(`SELECT pl.*, ${SEATS_TAKEN} AS taken FROM plans pl WHERE pl.id = ?`).bind(t - PENDING_HOLD, ctx.params.id).first();
    if (!pl || pl.status !== 'live') throw notFound('Plan not available');
    if (pl.starts_at < t - 3600e3) throw bad('This plan has already happened');
    if (pl.host_id === u.id) throw bad("You're hosting this one");
    const mine = await ctx.env.DB.prepare("SELECT id, status FROM bookings WHERE plan_id = ? AND user_id = ? AND (status = 'confirmed' OR (status = 'pending' AND created_at > ?))").bind(pl.id, u.id, t - PENDING_HOLD).first();
    if (mine && mine.status === 'confirmed') throw conflict("You're already going");
    if (pl.capacity && pl.taken + qty > pl.capacity) throw conflict(pl.capacity - pl.taken > 0 ? `Only ${pl.capacity - pl.taken} spots left` : 'This plan is full');

    const bid = id('bk_');
    const amount = pl.price * qty;
    if (!amount) {
      await ctx.env.DB.prepare("INSERT INTO bookings (id, plan_id, user_id, qty, amount, status, created_at) VALUES (?,?,?,?,0,'confirmed',?)").bind(bid, pl.id, u.id, qty, t).run();
      await award(ctx.env, u.id, 'booking', bid);
      await notify(ctx.env, pl.host_id, 'new_guest', { plan_id: pl.id, qty });
      return json({ booking_id: bid, status: 'confirmed' }, 201);
    }
    if (!paymentsReady(ctx.env)) throw new HttpError(503, "Paid bookings aren't switched on yet. Try a free plan for now.");
    if (mine) await ctx.env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").bind(mine.id).run();
    await ctx.env.DB.prepare("INSERT INTO bookings (id, plan_id, user_id, qty, amount, status, created_at) VALUES (?,?,?,?,?,'pending',?)").bind(bid, pl.id, u.id, qty, amount, t).run();
    const pay = await startPayment(ctx.env, u.id, 'plan', bid, amount);
    await ctx.env.DB.prepare('UPDATE bookings SET payment_id = ? WHERE id = ?').bind(pay.payment_id, bid).run();
    return json({ booking_id: bid, status: 'pending', ...pay }, 201);
  });

  r.post('/api/bookings/:id/cancel', async (ctx) => {
    const u = await requireUser(ctx);
    const bk = await ctx.env.DB.prepare('SELECT b.*, pl.starts_at, pl.host_id FROM bookings b JOIN plans pl ON pl.id = b.plan_id WHERE b.id = ? AND b.user_id = ?').bind(ctx.params.id, u.id).first();
    if (!bk || bk.status === 'cancelled') throw notFound('Booking not found');
    if (bk.starts_at < now()) throw bad('This plan has already started');
    await ctx.env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").bind(bk.id).run();
    if (bk.status === 'confirmed') await notify(ctx.env, bk.host_id, 'guest_cancelled', { plan_id: bk.plan_id, qty: bk.qty });
    return { ok: true, refund_review: bk.amount > 0 && bk.status === 'confirmed' };
  });

  r.get('/api/me/bookings', async (ctx) => {
    const u = await requireUser(ctx);
    const me = await myProfile(ctx.env, u.id);
    const rows = await ctx.env.DB.prepare(
      `${PLAN_SELECT} WHERE mb.id IS NOT NULL ORDER BY pl.starts_at DESC LIMIT 100`
    ).bind(now() - PENDING_HOLD, u.id).all();
    return { plans: rows.results.map((x) => shapePlan(x, me, { full: true })) };
  });

  r.get('/api/me/hosting', async (ctx) => {
    const u = await requireUser(ctx);
    const me = await myProfile(ctx.env, u.id);
    const rows = await ctx.env.DB.prepare(`${PLAN_SELECT} WHERE pl.host_id = ? ORDER BY pl.starts_at DESC LIMIT 100`).bind(now() - PENDING_HOLD, u.id, u.id).all();
    return { plans: rows.results.map((x) => shapePlan(x, me, { full: true })) };
  });

  // After Razorpay Checkout succeeds the app sends the three values it got back.
  r.post('/api/payments/verify', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const pay = await ctx.env.DB.prepare('SELECT * FROM payments WHERE rz_order_id = ? AND user_id = ?').bind(String(b.razorpay_order_id || ''), u.id).first();
    if (!pay) throw notFound('Payment not found');
    if (!(await checkoutSignatureOk(ctx.env, pay.rz_order_id, b.razorpay_payment_id, b.razorpay_signature))) throw bad('Payment could not be verified');
    await markPaid(ctx.env, pay, String(b.razorpay_payment_id));
    return { ok: true, status: 'paid', purpose: pay.purpose, ref_id: pay.ref_id };
  });

  // Razorpay calls this directly (set it up in the Razorpay dashboard).
  r.post('/api/payments/webhook', async (ctx) => {
    const raw = await ctx.req.text();
    if (!(await webhookSignatureOk(ctx.env, raw, ctx.req.headers.get('x-razorpay-signature')))) throw bad('Bad signature');
    const evt = JSON.parse(raw);
    const p = evt.payload && evt.payload.payment && evt.payload.payment.entity;
    if (p && (evt.event === 'payment.captured' || evt.event === 'order.paid')) {
      const pay = await ctx.env.DB.prepare('SELECT * FROM payments WHERE rz_order_id = ?').bind(p.order_id).first();
      if (pay && p.amount === pay.amount) await markPaid(ctx.env, pay, p.id);
    }
    if (p && evt.event === 'payment.failed') {
      await ctx.env.DB.prepare("UPDATE payments SET status = 'failed', updated_at = ? WHERE rz_order_id = ? AND status = 'created'").bind(now(), p.order_id).run();
    }
    return { ok: true };
  }, { public: true });
}
