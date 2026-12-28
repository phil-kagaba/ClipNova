import { Router } from 'express';
import { z } from 'zod';
import { many, one, query } from '../db/pool.js';
import { validate } from '../middleware/validate.js';
import { heavyLimiter } from '../middleware/rateLimit.js';
import { ah, badRequest } from '../utils/errors.js';
import { buildCaptionCues, toSrt } from '../services/analysis/boundaries.js';
import { regenerateCopy, PLATFORMS } from '../services/analysis/index.js';
import { addUsage, assertQuota, getSubscription } from '../services/billing.js';
import { enqueue } from '../queue/index.js';
import { owned, presentClip, presentExport, presentProject } from './helpers.js';

const r = Router();

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const editsSchema = z.object({
  aspect: z.enum(['9:16', '1:1', '16:9', '4:5']).optional(),
  crop: z.object({ mode: z.enum(['center', 'manual', 'face']).optional(), x: z.number().min(0).max(1).optional(), y: z.number().min(0).max(1).optional(), zoom: z.number().min(1).max(3).optional() }).optional(),
  captions: z.object({
    enabled: z.boolean().optional(),
    template: z.enum(['modern', 'bold', 'karaoke', 'minimal', 'neon']).optional(),
    font: z.string().max(60).regex(/^[\w\s-]+$/).optional(),
    size: z.number().int().min(20).max(160).optional(),
    color: hex.optional(),
    highlightColor: hex.optional(),
    outline: z.number().min(0).max(12).optional(),
    uppercase: z.boolean().optional(),
    position: z.enum(['top', 'middle', 'bottom']).optional(),
    maxWords: z.number().int().min(1).max(10).optional(),
  }).optional(),
  audio: z.object({ enhance: z.boolean().optional(), denoise: z.boolean().optional(), normalize: z.boolean().optional(), music: z.null().optional() }).optional(),
  branding: z.object({ watermarkText: z.string().max(40).optional(), watermarkPosition: z.enum(['top-right', 'top-left', 'bottom-right', 'bottom-left']).optional() }).optional(),
  intro: z.object({ text: z.string().max(80).optional(), duration: z.number().min(0.5).max(5).optional() }).optional(),
  outro: z.object({ text: z.string().max(80).optional(), duration: z.number().min(0.5).max(5).optional() }).optional(),
  transition: z.enum(['none', 'fade']).optional(),
});

const cueSchema = z.object({
  start: z.number().min(0), end: z.number().min(0), text: z.string().max(300),
  highlights: z.array(z.string().max(60)).max(20).optional(),
  words: z.array(z.object({ start: z.number(), end: z.number(), word: z.string().max(60) })).max(40).optional(),
});

// Library: every clip the user owns, newest first
r.get('/', validate({
  query: z.object({
    search: z.string().max(200).optional(),
    status: z.enum(['draft', 'rendering', 'ready', 'failed']).optional(),
    sort: z.enum(['recent', 'score']).default('recent'),
    limit: z.coerce.number().int().min(1).max(100).default(48),
    offset: z.coerce.number().int().min(0).default(0),
  }),
}), ah(async (req, res) => {
  const { search, status, sort, limit, offset } = req.query;
  const params = [req.user.id];
  const where = ['c.user_id=$1'];
  if (search) {
    params.push(`%${search}%`);
    where.push(`(c.title ILIKE $${params.length} OR array_to_string(c.hashtags,' ') ILIKE $${params.length})`);
  }
  if (status) {
    params.push(status);
    where.push(`c.status=$${params.length}`);
  }
  params.push(limit, offset);
  const rows = await many(
    `SELECT c.*, p.name AS project_name, COUNT(*) OVER()::int AS total FROM clips c JOIN projects p ON p.id=c.project_id
      WHERE ${where.join(' AND ')} ORDER BY ${sort === 'score' ? 'c.score DESC' : 'c.created_at DESC'}
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  res.json({ total: rows[0]?.total || 0, clips: await Promise.all(rows.map(presentClip)) });
}));

r.get('/:id', ah(async (req, res) => {
  const c = await owned('clips', req.params.id, req.user.id);
  const project = await one('SELECT * FROM projects WHERE id=$1', [c.project_id]);
  const siblings = await many('SELECT id, title, score, start_sec, end_sec, status FROM clips WHERE project_id=$1 ORDER BY score DESC', [c.project_id]);
  const exports = await many('SELECT * FROM exports WHERE clip_id=$1 ORDER BY created_at DESC LIMIT 10', [c.id]);
  const sub = await getSubscription(req.user.id);
  res.json({
    clip: await presentClip(c),
    project: await presentProject(project),
    siblings,
    exports: await Promise.all(exports.map((e) => presentExport(e, c.title))),
    limits: { maxResolution: sub.plan.max_export_resolution, watermark: sub.plan.watermark, publishing: sub.plan.publishing_enabled },
  });
}));

r.patch('/:id', validate({
  body: z.object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(2000).optional(),
    hashtags: z.array(z.string().trim().max(60).regex(/^#?[\p{L}\p{N}_]+$/u, 'Hashtags may only contain letters, numbers and _')).max(30).optional(),
    cta: z.string().max(300).optional(),
    platform_copy: z.record(z.enum(PLATFORMS), z.string().max(3000)).optional(),
    start_sec: z.number().min(0).optional(),
    end_sec: z.number().min(0).optional(),
    edits: editsSchema.optional(),
    captions: z.array(cueSchema).max(2000).optional(),
    regenerateCaptions: z.boolean().optional(),
  }),
}), ah(async (req, res) => {
  const c = await owned('clips', req.params.id, req.user.id);
  const b = req.body;
  const project = await one('SELECT duration_sec FROM projects WHERE id=$1', [c.project_id]);
  const start = b.start_sec ?? c.start_sec;
  const end = b.end_sec ?? c.end_sec;
  if (end - start < 3) throw badRequest('Clips must be at least 3 seconds long.');
  if (end - start > 180) throw badRequest('Clips can be at most 3 minutes long.');
  if (project.duration_sec && end > project.duration_sec + 0.5) throw badRequest('Clip end is past the end of the video.');

  let captions = b.captions ?? c.captions;
  const boundsChanged = start !== c.start_sec || end !== c.end_sec;
  if (b.regenerateCaptions || (boundsChanged && !b.captions)) {
    const t = await one('SELECT segments FROM transcripts WHERE project_id=$1', [c.project_id]);
    const maxWords = b.edits?.captions?.maxWords ?? c.edits?.captions?.maxWords ?? 4;
    const highlight = [...new Set((c.captions || []).flatMap((x) => x.highlights || []))];
    captions = t ? buildCaptionCues(t.segments, start, end, { maxWords, highlight }) : captions;
  }
  const edits = b.edits ? deepMerge(c.edits || {}, b.edits) : c.edits;
  const renderAffecting = boundsChanged || b.edits || b.captions || b.regenerateCaptions;

  const row = await one(
    `UPDATE clips SET title=$2, description=$3, hashtags=$4, cta=$5, platform_copy=$6, start_sec=$7, end_sec=$8,
            edits=$9, captions=$10, status=CASE WHEN $11 AND status<>'rendering' THEN 'draft' ELSE status END, updated_at=now()
      WHERE id=$1 RETURNING *`,
    [c.id, b.title ?? c.title, b.description ?? c.description, (b.hashtags ?? c.hashtags).map((h) => h.replace(/^#/, '')),
      b.cta ?? c.cta, JSON.stringify(b.platform_copy ? { ...c.platform_copy, ...b.platform_copy } : c.platform_copy),
      start, end, JSON.stringify(edits), JSON.stringify(captions), !!renderAffecting],
  );
  res.json({ clip: await presentClip(row) });
}));

function deepMerge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(a?.[k] || {}, v) : v;
  return out;
}

r.post('/:id/duplicate', ah(async (req, res) => {
  const c = await owned('clips', req.params.id, req.user.id);
  await assertQuota(req.user.id, { clips: 1 });
  const row = await one(
    `INSERT INTO clips (project_id, user_id, title, description, hashtags, cta, platform_copy, reason, category, score,
                        start_sec, end_sec, edits, captions, status, thumbnail_key, is_ai_mock, duplicated_from)
     SELECT project_id, user_id, title || ' (copy)', description, hashtags, cta, platform_copy, reason, category, score,
            start_sec, end_sec, edits, captions, 'draft', thumbnail_key, is_ai_mock, id
       FROM clips WHERE id=$1 RETURNING *`,
    [c.id],
  );
  await addUsage(req.user.id, { clips: 1 });
  res.status(201).json({ clip: await presentClip(row) });
}));

r.delete('/:id', ah(async (req, res) => {
  const c = await owned('clips', req.params.id, req.user.id);
  await query('DELETE FROM clips WHERE id=$1', [c.id]);
  res.json({ ok: true });
}));

r.post('/:id/regenerate-copy', heavyLimiter, ah(async (req, res) => {
  const c = await owned('clips', req.params.id, req.user.id);
  await assertQuota(req.user.id, { credits: 1 });
  const t = await one('SELECT segments FROM transcripts WHERE project_id=$1', [c.project_id]);
  const p = await one('SELECT title FROM projects WHERE id=$1', [c.project_id]);
  if (!t) throw badRequest('This project has no transcript yet.');
  const { copy, isMock } = await regenerateCopy({ segments: t.segments, start: c.start_sec, end: c.end_sec, title: p.title });
  if (!copy) throw badRequest('Could not generate copy for this range.');
  if (!isMock) await addUsage(req.user.id, { credits: 1 });
  res.json({
    suggestion: { title: copy.title, description: copy.description, hashtags: copy.hashtags, cta: copy.cta, platform_copy: copy.platform_copy },
    isMock,
  });
}));

r.get('/:id/srt', ah(async (req, res) => {
  const c = await owned('clips', req.params.id, req.user.id);
  const name = (c.title || 'clip').replace(/[^\w-]+/g, '-').slice(0, 60);
  res.setHeader('content-type', 'application/x-subrip; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="${name}.srt"`);
  res.send(toSrt(c.captions || []));
}));

// ───────────── Export ─────────────
const exportBody = z.object({ resolution: z.union([z.literal(720), z.literal(1080)]).default(1080), quality: z.enum(['high', 'medium', 'low']).default('high') });

async function queueExport(userId, clip, { resolution, quality }) {
  const sub = await getSubscription(userId);
  if (resolution > sub.plan.max_export_resolution)
    throw badRequest(`Your plan exports up to ${sub.plan.max_export_resolution}p. Upgrade for ${resolution}p.`);
  const ex = await one(
    `INSERT INTO exports (clip_id, user_id, resolution, quality) VALUES ($1,$2,$3,$4) RETURNING *`,
    [clip.id, userId, resolution, quality],
  );
  await enqueue('export_clip', { userId, projectId: clip.project_id, refId: ex.id, priority: sub.plan.priority });
  return ex;
}

r.post('/:id/export', heavyLimiter, validate({ body: exportBody }), ah(async (req, res) => {
  const c = await owned('clips', req.params.id, req.user.id);
  const ex = await queueExport(req.user.id, c, req.body);
  res.status(202).json({ export: ex });
}));

r.post('/export-batch', heavyLimiter, validate({ body: exportBody.extend({ clipIds: z.array(z.string().uuid()).min(1).max(50) }) }), ah(async (req, res) => {
  const out = [];
  for (const id of req.body.clipIds) {
    const c = await owned('clips', id, req.user.id);
    out.push(await queueExport(req.user.id, c, req.body));
  }
  res.status(202).json({ exports: out });
}));

export default r;
