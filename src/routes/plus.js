// Spectrum Plus: plans, checkout and status.
import { readJson, bad, HttpError } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { startPayment } from '../lib/payments.js';
import { PLUS_PLANS, plusPlan, plusStatus, extendPlus } from '../lib/plus.js';
import { notify } from '../lib/core.js';

export function plusRoutes(r) {
  r.get('/api/plus', async (ctx) => {
    const u = await requireUser(ctx);
    const row = await ctx.env.DB.prepare('SELECT role, plus_until FROM users WHERE id = ?').bind(u.id).first();
    return { ...plusStatus(row), plans: PLUS_PLANS };
  });

  // Starts a Razorpay payment. The app then opens Checkout and calls /api/payments/verify.
  r.post('/api/plus/checkout', async (ctx) => {
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const plan = plusPlan(b.plan);
    if (!plan) throw bad('Choose a plan', { field: 'plan' });
    return startPayment(ctx.env, u.id, 'plus', plan.id, plan.amount);
  });

  // Testing only (DEV_MODE): turns Plus on without paying.
  r.post('/api/plus/dev-activate', async (ctx) => {
    if (ctx.env.DEV_MODE !== 'true') throw new HttpError(404, 'Not found');
    const u = await requireUser(ctx);
    const b = await readJson(ctx.req);
    const until = await extendPlus(ctx.env, u.id, plusPlan(b.plan) ? b.plan : 'month');
    await notify(ctx.env, u.id, 'plus_started', { until });
    return { ok: true, active: true, until };
  });
}
