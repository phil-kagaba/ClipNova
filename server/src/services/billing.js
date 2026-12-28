/**
 * Plans, subscriptions and quota enforcement. All limits come from the `plans` table
 * (admin-editable), never from constants in code.
 */
import { one, query } from '../db/pool.js';
import { quotaExceeded } from '../utils/errors.js';

export async function getSubscription(userId) {
  let sub = await one(
    `SELECT s.*, row_to_json(p.*) AS plan
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id
      WHERE s.user_id = $1`,
    [userId],
  );
  if (!sub) {
    const free = await one(`SELECT id FROM plans WHERE code='free'`);
    if (!free) throw new Error('No "free" plan configured. Run `npm run db:seed`.');
    await query(`INSERT INTO subscriptions (user_id, plan_id) VALUES ($1,$2) ON CONFLICT (user_id) DO NOTHING`, [userId, free.id]);
    return getSubscription(userId);
  }
  // Roll the usage period forward for free/manual plans whose period has ended.
  if (new Date(sub.current_period_end) < new Date() && sub.provider !== 'stripe') {
    await query(
      `UPDATE subscriptions SET current_period_start = date_trunc('month', now()),
              current_period_end = date_trunc('month', now()) + interval '1 month', updated_at = now()
        WHERE user_id=$1`,
      [userId],
    );
    return getSubscription(userId);
  }
  // A canceled/past-due subscription falls back to free-plan limits.
  if (!['active', 'trialing'].includes(sub.status) && sub.plan.code !== 'free') {
    const free = await one(`SELECT row_to_json(p.*) AS plan FROM plans p WHERE code='free'`);
    sub = { ...sub, plan: free.plan, effective_downgrade: true };
  }
  return sub;
}

const periodKey = (sub) => new Date(sub.current_period_start).toISOString().slice(0, 10);

export async function getUsage(userId, sub) {
  sub ||= await getSubscription(userId);
  const row = await one(`SELECT * FROM usage_counters WHERE user_id=$1 AND period_start=$2`, [userId, periodKey(sub)]);
  const storage = await one(`SELECT COALESCE(SUM(size_bytes),0)::bigint AS bytes FROM storage_objects WHERE user_id=$1`, [userId]);
  return {
    period_start: sub.current_period_start,
    period_end: sub.current_period_end,
    minutes_used: Number(row?.minutes_used || 0),
    clips_used: row?.clips_used || 0,
    credits_used: row?.credits_used || 0,
    exports_used: row?.exports_used || 0,
    storage_bytes: Number(storage.bytes),
  };
}

export async function addUsage(userId, { minutes = 0, clips = 0, credits = 0, exports = 0 }) {
  const sub = await getSubscription(userId);
  await query(
    `INSERT INTO usage_counters (user_id, period_start, minutes_used, clips_used, credits_used, exports_used)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (user_id, period_start) DO UPDATE SET
       minutes_used = usage_counters.minutes_used + EXCLUDED.minutes_used,
       clips_used   = usage_counters.clips_used + EXCLUDED.clips_used,
       credits_used = usage_counters.credits_used + EXCLUDED.credits_used,
       exports_used = usage_counters.exports_used + EXCLUDED.exports_used`,
    [userId, periodKey(sub), minutes, clips, credits, exports],
  );
}

/** Throws 402 quota_exceeded if the requested work would exceed the plan. */
export async function assertQuota(userId, { minutes = 0, clips = 0, credits = 0, storageBytes = 0 } = {}) {
  const sub = await getSubscription(userId);
  const u = await getUsage(userId, sub);
  const p = sub.plan;
  if (minutes && u.minutes_used + minutes > p.monthly_minutes)
    throw quotaExceeded(`This video needs ${minutes.toFixed(1)} min but only ${Math.max(0, p.monthly_minutes - u.minutes_used).toFixed(1)} of your ${p.monthly_minutes} monthly minutes remain. Upgrade your plan to continue.`);
  if (clips && u.clips_used + clips > p.monthly_clips)
    throw quotaExceeded(`Monthly clip limit (${p.monthly_clips}) reached. Upgrade your plan to generate more clips.`);
  if (credits && u.credits_used + credits > p.monthly_ai_credits)
    throw quotaExceeded(`Monthly AI credits (${p.monthly_ai_credits}) exhausted.`);
  if (storageBytes && u.storage_bytes + storageBytes > p.storage_mb * 1024 * 1024)
    throw quotaExceeded(`Storage limit (${p.storage_mb} MB) reached. Delete old projects or upgrade.`);
  return { sub, usage: u };
}

export async function activatePlan(userId, planId, { provider, customerId, subscriptionId, periodEnd, status = 'active' } = {}) {
  await query(
    `INSERT INTO subscriptions (user_id, plan_id, status, provider, provider_customer_id, provider_subscription_id,
                                current_period_start, current_period_end)
     VALUES ($1,$2,$3,$4,$5,$6, now(), COALESCE($7::timestamptz, now() + interval '1 month'))
     ON CONFLICT (user_id) DO UPDATE SET plan_id=EXCLUDED.plan_id, status=EXCLUDED.status, provider=EXCLUDED.provider,
       provider_customer_id=COALESCE(EXCLUDED.provider_customer_id, subscriptions.provider_customer_id),
       provider_subscription_id=COALESCE(EXCLUDED.provider_subscription_id, subscriptions.provider_subscription_id),
       current_period_start=now(), current_period_end=EXCLUDED.current_period_end, cancel_at_period_end=false, updated_at=now()`,
    [userId, planId, status, provider || 'manual', customerId || null, subscriptionId || null, periodEnd || null],
  );
}
