import express, { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { many, one } from '../db/pool.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { ah, badRequest, notFound } from '../utils/errors.js';
import { getSubscription, getUsage } from '../services/billing.js';
import { payments } from '../services/payments/index.js';
import { logger } from '../utils/logger.js';

export const plansRouter = Router();
plansRouter.get('/', ah(async (_req, res) => {
  res.json({
    plans: await many(
      `SELECT id, code, name, description, price_cents, currency, interval, monthly_minutes, monthly_clips, monthly_ai_credits,
              max_export_resolution, storage_mb, watermark, publishing_enabled, features
         FROM plans WHERE is_active ORDER BY sort_order, price_cents`,
    ),
    provider: env.payments.provider,
  });
}));

const r = Router();

r.get('/', requireAuth, ah(async (req, res) => {
  const sub = await getSubscription(req.user.id);
  const usage = await getUsage(req.user.id, sub);
  const history = await many(
    `SELECT pm.*, p.name AS plan_name FROM payments pm LEFT JOIN plans p ON p.id=pm.plan_id WHERE pm.user_id=$1 ORDER BY pm.created_at DESC LIMIT 20`,
    [req.user.id],
  );
  res.json({ subscription: sub, usage, payments: history, provider: env.payments.provider });
}));

r.post('/checkout', requireAuth, validate({ body: z.object({ planId: z.string().uuid() }) }), ah(async (req, res) => {
  const plan = await one('SELECT * FROM plans WHERE id=$1 AND is_active', [req.body.planId]);
  if (!plan) throw notFound('Plan not found.');
  if (plan.price_cents === 0) throw badRequest('The free plan does not need checkout.');
  res.json(await payments.createCheckout({ user: req.user, plan }));
}));

r.post('/portal', requireAuth, ah(async (req, res) => res.json(await payments.portal({ user: req.user }))));

export default r;

/** Stripe webhook: must receive the raw body for signature verification, mounted before express.json(). */
export const webhookRouter = Router();
webhookRouter.post('/', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  try {
    const result = await payments.handleWebhook(req.body, req.get('stripe-signature'));
    res.json(result);
  } catch (e) {
    logger.warn({ err: e }, 'webhook rejected');
    res.status(400).json({ error: { code: 'webhook_error', message: e.message } });
  }
});
