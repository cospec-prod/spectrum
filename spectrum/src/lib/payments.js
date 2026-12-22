// Razorpay: create an order, verify the checkout signature, handle webhooks.
// Works once RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set as secrets.
import { HttpError } from './http.js';
import { id, now, hmacHex, safeEqual } from './crypto.js';
import { award, notify } from './core.js';
import { extendPlus } from './plus.js';

export const paymentsReady = (env) => !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

export async function startPayment(env, userId, purpose, refId, amount) {
  if (!paymentsReady(env)) throw new HttpError(503, purpose === 'plus' ? "Payments aren't switched on yet. Please try again soon." : "Paid bookings aren't switched on yet. Try a free plan for now.");
  const pid = id('pay_');
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      authorization: 'Basic ' + btoa(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET),
      'content-type': 'application/json',
    },
    body: JSON.stringify({ amount, currency: 'INR', receipt: pid, notes: { purpose, ref_id: refId, user_id: userId } }),
  });
  if (!r.ok) throw new HttpError(502, "We couldn't start the payment. Please try again.");
  const order = await r.json();
  const t = now();
  await env.DB.prepare('INSERT INTO payments (id, user_id, purpose, ref_id, amount, status, rz_order_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(pid, userId, purpose, refId, amount, 'created', order.id, t, t).run();
  // The app opens Razorpay Checkout with these values.
  return { payment_id: pid, razorpay: { key: env.RAZORPAY_KEY_ID, order_id: order.id, amount, currency: 'INR', name: env.APP_NAME || 'Spectrum' } };
}

export async function checkoutSignatureOk(env, orderId, paymentId, signature) {
  const expected = await hmacHex(env.RAZORPAY_KEY_SECRET, orderId + '|' + paymentId);
  return safeEqual(expected, String(signature || ''));
}
export async function webhookSignatureOk(env, rawBody, signature) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) return false;
  return safeEqual(await hmacHex(env.RAZORPAY_WEBHOOK_SECRET, rawBody), String(signature || ''));
}

// Marks a payment paid and confirms what it was for. Safe to call twice.
export async function markPaid(env, payment, rzPaymentId) {
  if (payment.status === 'paid') return false;
  const t = now();
  const res = await env.DB.prepare("UPDATE payments SET status = 'paid', rz_payment_id = ?, updated_at = ? WHERE id = ? AND status != 'paid'")
    .bind(rzPaymentId, t, payment.id).run();
  if (!res.meta.changes) return false;
  if (payment.purpose === 'plan') {
    await env.DB.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").bind(payment.ref_id).run();
    const bk = await env.DB.prepare('SELECT plan_id FROM bookings WHERE id = ?').bind(payment.ref_id).first();
    await award(env, payment.user_id, 'booking', payment.ref_id);
    await notify(env, payment.user_id, 'booking_confirmed', { booking_id: payment.ref_id, plan_id: bk && bk.plan_id });
  } else if (payment.purpose === 'plus') {
    const until = await extendPlus(env, payment.user_id, payment.ref_id);
    await notify(env, payment.user_id, 'plus_started', { until });
  } else if (payment.purpose === 'counsel') {
    await env.DB.prepare("UPDATE counsel_bookings SET status = 'confirmed' WHERE id = ?").bind(payment.ref_id).run();
    await notify(env, payment.user_id, 'session_confirmed', { booking_id: payment.ref_id });
  }
  return true;
}
