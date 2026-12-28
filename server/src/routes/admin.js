import { Router } from 'express';
import { z } from 'zod';
import { many, one, query } from '../db/pool.js';
import { validate } from '../middleware/validate.js';
import { ah, badRequest, notFound } from '../utils/errors.js';
import { activatePlan } from '../services/billing.js';
import { getQueue } from '../queue/index.js';

const r = Router();

const audit = (req, action, target, meta = {}) =>
  query('INSERT INTO audit_logs (user_id, action, target, meta, ip) VALUES ($1,$2,$3,$4,$5)', [req.user.id, action, target, JSON.stringify(meta), req.ip]);

r.get('/stats', ah(async (_req, res) => {
  const stats = await one(
    `SELECT (SELECT COUNT(*)::int FROM users) AS users,
            (SELECT COUNT(*)::int FROM users WHERE created_at > now() - interval '7 days') AS new_users_7d,
            (SELECT COUNT(*)::int FROM projects) AS projects,
            (SELECT COUNT(*)::int FROM clips) AS clips,
            (SELECT COUNT(*)::int FROM projects WHERE status='failed') AS failed_projects,
            (SELECT COALESCE(SUM(size_bytes),0)::bigint FROM storage_objects) AS storage_bytes,
            (SELECT COUNT(*)::int FROM payments WHERE status='pending') AS pending_payments`,
  );
  let queue = null;
  try {
    queue = await getQueue().getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed', 'prioritized');
  } catch {
    /* redis down */
  }
  const byPlan = await many(`SELECT p.name, COUNT(s.*)::int AS n FROM plans p LEFT JOIN subscriptions s ON s.plan_id=p.id GROUP BY p.name, p.sort_order ORDER BY p.sort_order`);
  res.json({ stats, queue, byPlan });
}));

// ───────────── Plans (pricing is configured here, not in code) ─────────────
const planBody = z.object({
  code: z.string().regex(/^[a-z0-9_-]{2,30}$/),
  name: z.string().min(1).max(60),
  description: z.string().max(300).default(''),
  price_cents: z.number().int().min(0).max(10_000_000),
  currency: z.string().length(3).toLowerCase().default('usd'),
  interval: z.enum(['month', 'year']).default('month'),
  stripe_price_id: z.string().max(100).nullable().optional(),
  monthly_minutes: z.number().int().min(0),
  monthly_clips: z.number().int().min(0),
  monthly_ai_credits: z.number().int().min(0),
  max_export_resolution: z.union([z.literal(720), z.literal(1080)]),
  storage_mb: z.number().int().min(0),
  watermark: z.boolean(),
  publishing_enabled: z.boolean(),
  priority: z.number().int().min(1).max(100),
  features: z.array(z.string().max(120)).max(12).default([]),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().default(0),
});
const cols = Object.keys(planBody.shape);

r.get('/plans', ah(async (_req, res) => res.json({ plans: await many('SELECT * FROM plans ORDER BY sort_order, price_cents') })));

r.post('/plans', validate({ body: planBody }), ah(async (req, res) => {
  const vals = cols.map((c) => (c === 'features' ? JSON.stringify(req.body[c]) : req.body[c] ?? null));
  const plan = await one(`INSERT INTO plans (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals);
  await audit(req, 'plan.create', plan.id, req.body);
  res.status(201).json({ plan });
}));

r.patch('/plans/:id', validate({ body: planBody.partial() }), ah(async (req, res) => {
  const entries = Object.entries(req.body);
  if (!entries.length) throw badRequest('Nothing to update.');
  const sets = entries.map(([k], i) => `${k}=$${i + 2}`);
  const vals = entries.map(([k, v]) => (k === 'features' ? JSON.stringify(v) : v));
  const plan = await one(`UPDATE plans SET ${sets.join(',')}, updated_at=now() WHERE id=$1 RETURNING *`, [req.params.id, ...vals]);
  if (!plan) throw notFound();
  await audit(req, 'plan.update', plan.id, req.body);
  res.json({ plan });
}));

// ───────────── Users ─────────────
r.get('/users', validate({ query: z.object({ search: z.string().max(200).optional() }) }), ah(async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.search) {
    params.push(`%${req.query.search}%`);
    where = 'WHERE u.email ILIKE $1 OR u.name ILIKE $1';
  }
  res.json({
    users: await many(
      `SELECT u.id, u.email, u.name, u.role, u.created_at, p.name AS plan, s.status AS sub_status,
              (SELECT COUNT(*)::int FROM projects WHERE user_id=u.id) AS projects
         FROM users u LEFT JOIN subscriptions s ON s.user_id=u.id LEFT JOIN plans p ON p.id=s.plan_id
         ${where} ORDER BY u.created_at DESC LIMIT 100`,
      params,
    ),
  });
}));

r.patch('/users/:id', validate({ body: z.object({ role: z.enum(['user', 'admin']).optional(), planId: z.string().uuid().optional() }) }), ah(async (req, res) => {
  const u = await one('SELECT id FROM users WHERE id=$1', [req.params.id]);
  if (!u) throw notFound();
  if (req.body.role) {
    if (u.id === req.user.id && req.body.role !== 'admin') throw badRequest('You cannot remove your own admin role.');
    await query('UPDATE users SET role=$2 WHERE id=$1', [u.id, req.body.role]);
  }
  if (req.body.planId) await activatePlan(u.id, req.body.planId, { provider: 'manual' });
  await audit(req, 'user.update', u.id, req.body);
  res.json({ ok: true });
}));

// ───────────── Manual payments ─────────────
r.get('/payments', ah(async (_req, res) => {
  res.json({
    payments: await many(
      `SELECT pm.*, u.email, p.name AS plan_name FROM payments pm JOIN users u ON u.id=pm.user_id LEFT JOIN plans p ON p.id=pm.plan_id
        ORDER BY (pm.status='pending') DESC, pm.created_at DESC LIMIT 100`,
    ),
  });
}));

r.post('/payments/:id/confirm', validate({ body: z.object({ reference: z.string().max(200).optional() }) }), ah(async (req, res) => {
  const p = await one(`SELECT * FROM payments WHERE id=$1 AND status='pending'`, [req.params.id]);
  if (!p) throw notFound('Pending payment not found.');
  await query(`UPDATE payments SET status='succeeded', provider_ref=$2, note='Confirmed by admin' WHERE id=$1`, [p.id, req.body.reference || null]);
  await activatePlan(p.user_id, p.plan_id, { provider: 'manual' });
  await audit(req, 'payment.confirm', p.id, req.body);
  res.json({ ok: true });
}));

r.post('/payments/:id/reject', ah(async (req, res) => {
  const p = await one(`UPDATE payments SET status='failed', note='Rejected by admin' WHERE id=$1 AND status='pending' RETURNING id`, [req.params.id]);
  if (!p) throw notFound('Pending payment not found.');
  await audit(req, 'payment.reject', p.id);
  res.json({ ok: true });
}));

r.get('/jobs', ah(async (_req, res) => {
  res.json({
    jobs: await many(
      `SELECT j.*, u.email FROM jobs j JOIN users u ON u.id=j.user_id ORDER BY j.created_at DESC LIMIT 100`,
    ),
  });
}));

r.get('/audit', ah(async (_req, res) => {
  res.json({ logs: await many(`SELECT a.*, u.email FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 200`) });
}));

export default r;
