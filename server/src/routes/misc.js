/** Folders, exports, jobs and dashboard stats. */
import { Router } from 'express';
import { z } from 'zod';
import { many, one, query } from '../db/pool.js';
import { validate } from '../middleware/validate.js';
import { ah, conflict } from '../utils/errors.js';
import { getSubscription, getUsage } from '../services/billing.js';
import { owned, presentExport, presentProject } from './helpers.js';
import { env } from '../config/env.js';

export const folders = Router();
folders.get('/', ah(async (req, res) => {
  res.json({
    folders: await many(
      `SELECT f.*, (SELECT COUNT(*)::int FROM projects p WHERE p.folder_id=f.id) AS project_count FROM folders f WHERE user_id=$1 ORDER BY name`,
      [req.user.id],
    ),
  });
}));
const folderBody = z.object({ name: z.string().trim().min(1).max(80) });
folders.post('/', validate({ body: folderBody }), ah(async (req, res) => {
  try {
    res.status(201).json({ folder: await one('INSERT INTO folders (user_id, name) VALUES ($1,$2) RETURNING *', [req.user.id, req.body.name]) });
  } catch (e) {
    if (e.code === '23505') throw conflict('A folder with that name already exists.');
    throw e;
  }
}));
folders.patch('/:id', validate({ body: folderBody }), ah(async (req, res) => {
  const f = await owned('folders', req.params.id, req.user.id);
  res.json({ folder: await one('UPDATE folders SET name=$2 WHERE id=$1 RETURNING *', [f.id, req.body.name]) });
}));
folders.delete('/:id', ah(async (req, res) => {
  const f = await owned('folders', req.params.id, req.user.id);
  await query('DELETE FROM folders WHERE id=$1', [f.id]); // projects keep existing (folder_id -> NULL)
  res.json({ ok: true });
}));

export const exportsRouter = Router();
exportsRouter.get('/', ah(async (req, res) => {
  const rows = await many(
    `SELECT e.*, c.title FROM exports e JOIN clips c ON c.id=e.clip_id WHERE e.user_id=$1 ORDER BY e.created_at DESC LIMIT 50`,
    [req.user.id],
  );
  res.json({ exports: await Promise.all(rows.map((e) => presentExport(e, e.title))) });
}));
exportsRouter.get('/:id', ah(async (req, res) => {
  const e = await owned('exports', req.params.id, req.user.id);
  const c = await one('SELECT title FROM clips WHERE id=$1', [e.clip_id]);
  res.json({ export: await presentExport(e, c?.title) });
}));

export const jobs = Router();
jobs.get('/', validate({ query: z.object({ active: z.enum(['true', 'false']).optional() }) }), ah(async (req, res) => {
  const active = req.query.active === 'true';
  res.json({
    jobs: await many(
      `SELECT j.*, p.name AS project_name FROM jobs j LEFT JOIN projects p ON p.id=j.project_id
        WHERE j.user_id=$1 ${active ? `AND j.status IN ('queued','active')` : ''} ORDER BY j.created_at DESC LIMIT 50`,
      [req.user.id],
    ),
  });
}));
jobs.get('/:id', ah(async (req, res) => res.json({ job: await owned('jobs', req.params.id, req.user.id) })));

export const dashboard = Router();
dashboard.get('/', ah(async (req, res) => {
  const uid = req.user.id;
  const [totals, recent, recentExports, scheduled, active] = await Promise.all([
    one(
      `SELECT (SELECT COUNT(*)::int FROM projects WHERE user_id=$1) AS videos,
              (SELECT COUNT(*)::int FROM projects WHERE user_id=$1 AND status='ready') AS videos_ready,
              (SELECT COUNT(*)::int FROM clips WHERE user_id=$1) AS clips,
              (SELECT COUNT(*)::int FROM exports WHERE user_id=$1 AND status='ready') AS exports,
              (SELECT COALESCE(SUM(duration_sec),0)::float FROM projects WHERE user_id=$1 AND status='ready') AS seconds_processed`,
      [uid],
    ),
    many(`SELECT p.*, (SELECT COUNT(*)::int FROM clips c WHERE c.project_id=p.id) AS clip_count FROM projects p WHERE user_id=$1 ORDER BY created_at DESC LIMIT 6`, [uid]),
    many(`SELECT e.*, c.title FROM exports e JOIN clips c ON c.id=e.clip_id WHERE e.user_id=$1 ORDER BY e.created_at DESC LIMIT 5`, [uid]),
    many(`SELECT pb.*, c.title AS clip_title FROM publications pb JOIN clips c ON c.id=pb.clip_id WHERE pb.user_id=$1 AND pb.status IN ('scheduled','pending','publishing','manual_pending') ORDER BY COALESCE(pb.scheduled_at, pb.created_at) LIMIT 5`, [uid]),
    many(`SELECT j.*, p.name AS project_name FROM jobs j LEFT JOIN projects p ON p.id=j.project_id WHERE j.user_id=$1 AND j.status IN ('queued','active') ORDER BY j.created_at DESC LIMIT 10`, [uid]),
  ]);
  const sub = await getSubscription(uid);
  const usage = await getUsage(uid, sub);
  res.json({
    totals,
    recentProjects: await Promise.all(recent.map(presentProject)),
    recentExports: await Promise.all(recentExports.map((e) => presentExport(e, e.title))),
    scheduled,
    activeJobs: active,
    subscription: { plan: sub.plan, status: sub.status, current_period_end: sub.current_period_end, downgraded: !!sub.effective_downgrade },
    usage,
  });
}));

dashboard.get('/analytics', ah(async (req, res) => {
  const uid = req.user.id;
  const [daily, categories, platforms, scoreBuckets] = await Promise.all([
    many(
      `SELECT d::date AS day,
              (SELECT COUNT(*)::int FROM clips c WHERE c.user_id=$1 AND c.created_at::date=d::date) AS clips,
              (SELECT COUNT(*)::int FROM exports e WHERE e.user_id=$1 AND e.created_at::date=d::date AND e.status='ready') AS exports
         FROM generate_series(now() - interval '29 days', now(), interval '1 day') d ORDER BY d`,
      [uid],
    ),
    many(`SELECT COALESCE(category,'other') AS category, COUNT(*)::int AS n, ROUND(AVG(score))::int AS avg_score FROM clips WHERE user_id=$1 GROUP BY 1 ORDER BY n DESC`, [uid]),
    many(`SELECT platform, status, COUNT(*)::int AS n FROM publications WHERE user_id=$1 GROUP BY 1,2 ORDER BY 1`, [uid]),
    many(`SELECT (score/10)*10 AS bucket, COUNT(*)::int AS n FROM clips WHERE user_id=$1 GROUP BY 1 ORDER BY 1`, [uid]),
  ]);
  res.json({
    daily, categories, platforms, scoreBuckets,
    note: 'View/like metrics from social platforms are not collected; these analytics cover activity inside ' + env.appName + '.',
  });
}));
