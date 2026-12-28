import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { many, one, query } from '../db/pool.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { ah, badRequest, forbidden } from '../utils/errors.js';
import { randomToken } from '../utils/crypto.js';
import { connectYoutube, PLATFORM_INFO, platformList, youtubeAuthUrl } from '../services/publishing/index.js';
import { getSubscription } from '../services/billing.js';
import { enqueue, getQueue } from '../queue/index.js';
import { owned, presentClip } from './helpers.js';

const r = Router();

r.get('/platforms', requireAuth, ah(async (req, res) => {
  const accounts = await many(
    'SELECT id, platform, external_id, display_name, created_at FROM social_accounts WHERE user_id=$1 ORDER BY created_at',
    [req.user.id],
  );
  const sub = await getSubscription(req.user.id);
  res.json({ platforms: platformList(), accounts, publishingEnabled: sub.plan.publishing_enabled });
}));

// YouTube OAuth connect
r.get('/youtube/connect', requireAuth, ah(async (req, res) => {
  if (!env.youtube.clientId) throw badRequest('YouTube publishing is not configured on this server (YOUTUBE_CLIENT_ID).');
  const sub = await getSubscription(req.user.id);
  if (!sub.plan.publishing_enabled) throw forbidden('Direct publishing is not included in your plan.');
  const state = randomToken(24);
  await query(`INSERT INTO oauth_states (state, purpose, user_id, expires_at) VALUES ($1,'youtube_connect',$2, now() + interval '10 minutes')`, [state, req.user.id]);
  res.json({ url: youtubeAuthUrl(state) });
}));

// Callback is hit by the browser redirect from Google; bound to the user via the stored state.
r.get('/youtube/callback', ah(async (req, res) => {
  const back = (q) => res.redirect(`${env.appUrl}/app/publishing?${q}`);
  if (req.query.error || !req.query.code) return back('error=cancelled');
  const st = await one(`DELETE FROM oauth_states WHERE state=$1 AND purpose='youtube_connect' AND expires_at > now() RETURNING *`, [String(req.query.state || '')]);
  if (!st) return back('error=state');
  try {
    await connectYoutube(st.user_id, String(req.query.code));
    back('connected=youtube');
  } catch (e) {
    back(`error=${encodeURIComponent(e.message.slice(0, 120))}`);
  }
}));

r.delete('/accounts/:id', requireAuth, ah(async (req, res) => {
  const a = await owned('social_accounts', req.params.id, req.user.id);
  await query('DELETE FROM social_accounts WHERE id=$1', [a.id]);
  res.json({ ok: true });
}));

// ───────────── Publications ─────────────
r.get('/publications', requireAuth, ah(async (req, res) => {
  const rows = await many(
    `SELECT pb.*, c.title AS clip_title, c.thumbnail_key, c.render_key, sa.display_name AS account_name
       FROM publications pb JOIN clips c ON c.id=pb.clip_id LEFT JOIN social_accounts sa ON sa.id=pb.social_account_id
      WHERE pb.user_id=$1 ORDER BY pb.created_at DESC LIMIT 100`,
    [req.user.id],
  );
  res.json({
    publications: await Promise.all(rows.map(async (p) => {
      const pc = await presentClip({ ...p, title: p.clip_title, start_sec: 0, end_sec: 0 });
      return { ...p, thumbnail_url: pc.thumbnail_url, download_url: pc.download_url };
    })),
  });
}));

r.post('/publications', requireAuth, validate({
  body: z.object({
    clipId: z.string().uuid(),
    platform: z.enum(Object.keys(PLATFORM_INFO)),
    socialAccountId: z.string().uuid().optional(),
    title: z.string().max(100).optional(),
    description: z.string().max(4900).optional(),
    privacy: z.enum(['public', 'unlisted', 'private']).default('public'),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
  }),
}), ah(async (req, res) => {
  const b = req.body;
  const clip = await owned('clips', b.clipId, req.user.id);
  const info = PLATFORM_INFO[b.platform];
  const mode = info.mode();
  if (b.scheduledAt && new Date(b.scheduledAt) < new Date(Date.now() - 60_000)) throw badRequest('Schedule time is in the past.');

  if (mode === 'manual' || !b.socialAccountId) {
    // Honest manual flow: track it, the user downloads and uploads themselves.
    const pub = await one(
      `INSERT INTO publications (user_id, clip_id, platform, mode, title, description, privacy, scheduled_at, status)
       VALUES ($1,$2,$3,'manual',$4,$5,$6,$7,'manual_pending') RETURNING *`,
      [req.user.id, clip.id, b.platform, b.title || clip.title, b.description || clip.platform_copy?.[b.platform] || clip.description, b.privacy, b.scheduledAt || null],
    );
    return res.status(201).json({ publication: pub, manual: true, uploadUrl: info.uploadUrl, note: info.note });
  }

  const sub = await getSubscription(req.user.id);
  if (!sub.plan.publishing_enabled) throw forbidden('Direct publishing is not included in your plan.');
  const account = await owned('social_accounts', b.socialAccountId, req.user.id);
  if (account.platform !== b.platform) throw badRequest('That account is for a different platform.');
  const pub = await one(
    `INSERT INTO publications (user_id, clip_id, social_account_id, platform, mode, title, description, privacy, scheduled_at, status)
     VALUES ($1,$2,$3,$4,'api',$5,$6,$7,$8,'pending') RETURNING *`,
    [req.user.id, clip.id, account.id, b.platform, b.title || clip.title,
      b.description || clip.platform_copy?.[b.platform] || `${clip.description}\n\n${clip.hashtags.map((h) => `#${h}`).join(' ')}`,
      b.privacy, b.scheduledAt || null],
  );
  // YouTube handles the schedule natively (publishAt), so the upload runs now.
  await enqueue('publish', { userId: req.user.id, projectId: clip.project_id, refId: pub.id, priority: sub.plan.priority });
  res.status(201).json({ publication: pub, manual: false });
}));

r.post('/publications/:id/mark-posted', requireAuth, validate({ body: z.object({ url: z.string().url().max(500).optional() }) }), ah(async (req, res) => {
  const p = await owned('publications', req.params.id, req.user.id);
  if (p.mode !== 'manual') throw badRequest('Only manual publications can be marked as posted.');
  await query(`UPDATE publications SET status='published', external_url=$2, updated_at=now() WHERE id=$1`, [p.id, req.body.url || null]);
  res.json({ ok: true });
}));

r.post('/publications/:id/cancel', requireAuth, ah(async (req, res) => {
  const p = await owned('publications', req.params.id, req.user.id);
  if (!['pending', 'manual_pending', 'scheduled'].includes(p.status)) throw badRequest('This publication can no longer be cancelled.');
  if (p.status === 'scheduled' && p.mode === 'api') throw badRequest('Already uploaded to YouTube as scheduled; change or delete it in YouTube Studio.');
  const job = await one(`SELECT id FROM jobs WHERE ref_id=$1 AND type='publish' ORDER BY created_at DESC LIMIT 1`, [p.id]);
  if (job) await (await getQueue().getJob(job.id))?.remove().catch(() => {});
  await query(`UPDATE publications SET status='canceled', updated_at=now() WHERE id=$1`, [p.id]);
  res.json({ ok: true });
}));

export default r;
