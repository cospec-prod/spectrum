// Spectrum Plus prices and status. Amounts are in paise.
import { HttpError } from './http.js';
import { now } from './crypto.js';

const DAY = 86400e3;
export const PLUS_PLANS = [
  { id: 'month', label: '1 month', amount: 49900, days: 30, per_month: 499 },
  { id: 'halfyear', label: '6 months', amount: 199900, days: 182, per_month: 333, save: '33%' },
  { id: 'year', label: '1 year', amount: 299900, days: 365, per_month: 250, save: '50%', best: true },
];
export const plusPlan = (pid) => PLUS_PLANS.find((p) => p.id === pid);

export function plusStatus(user) {
  const admin = user.role === 'admin';
  const until = user.plus_until || null;
  return { active: admin || (!!until && until > now()), until, admin };
}

// For features that need Plus. The app shows the Plus page when it sees code "plus_required".
export function requirePlus(ctx) {
  if (!ctx.user) throw new HttpError(401, 'Please log in');
  if (!plusStatus(ctx.user).active) {
    throw new HttpError(402, 'This needs Spectrum Plus', { code: 'plus_required' });
  }
  return ctx.user;
}

// Adds the plan's days, on top of any time still left.
export async function extendPlus(env, userId, pid) {
  const plan = plusPlan(pid);
  if (!plan) return null;
  const row = await env.DB.prepare('SELECT plus_until FROM users WHERE id = ?').bind(userId).first();
  const from = Math.max(now(), (row && row.plus_until) || 0);
  const until = from + plan.days * DAY;
  await env.DB.prepare('UPDATE users SET plus_until = ? WHERE id = ?').bind(until, userId).run();
  return until;
}
