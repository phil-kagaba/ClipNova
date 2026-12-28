import { Router } from 'express';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import { many, one, query } from '../db/pool.js';
import { validate } from '../middleware/validate.js';
import { heavyLimiter } from '../middleware/rateLimit.js';
import { ah, badRequest } from '../utils/errors.js';
import { detectSource } from '../services/urlSafety.js';
import { fetchMetadata } from '../services/ingest/index.js';
import { probe } from '../services/video/ffmpeg.js';
import { assertQuota, getSubscription } from '../services/billing.js';
import { removeObjects, signedUrl, storeFile } from '../services/storage/index.js';
import { enqueue } from '../queue/index.js';
import { owned, presentClip, presentProject } from './helpers.js';

const r = Router();

const settingsSchema = z.object({
  clipDuration: z.union([z.literal(30), z.literal(45), z.literal(60), z.literal(90)]).default(45),
  clipCount: z.number().int().min(1).max(20).default(6),
  aspect: z.enum(['9:16', '1:1', '16:9', '4:5']).default('9:16'),
  captions: z.boolean().default(true),
  captionTemplate: z.enum(['modern', 'bold', 'karaoke', 'minimal', 'neon']).default('modern'),
  language: z.string().max(10).default('auto'),
}).default({});

const rightsError = 'You must confirm you own this video or have permission to process and redistribute it.';

// Preview a URL before importing: validates the source and returns official metadata.
r.post('/preview-url', heavyLimiter, validate({ body: z.object({ url: z.string().max(2048) }) }), ah(async (req, res) => {
  let source;
  try {
    source = detectSource(req.body.url);
  } catch (e) {
    throw badRequest(e.message);
  }
  let meta;
  try {
    meta = await fetchMetadata(source);
  } catch (e) {
    throw badRequest(e.message);
  }
  const ingestible = source.platform === 'direct' || ['mock', 'provider'].includes(env.ingest.driver);
  res.json({
    source: { platform: source.platform, url: source.url },
    metadata: meta,
    ingestible,
    ingestMode: source.platform === 'direct' ? 'direct' : env.ingest.driver,
    notice: !ingestible
      ? `${source.platform} links need an authorized ingestion provider on this server. Upload the file instead if you own it.`
      : env.ingest.driver === 'mock' && source.platform !== 'direct'
        ? 'DEV MOCK: this server has no licensed ingestion provider, so a placeholder test video of the same length will be processed instead of the real footage.'
        : null,
  });
}));

r.post('/import', heavyLimiter, validate({
  body: z.object({
    url: z.string().max(2048),
    rightsConfirmed: z.literal(true, { errorMap: () => ({ message: rightsError }) }),
    name: z.string().trim().max(200).optional(),
    folderId: z.string().uuid().nullable().optional(),
    settings: settingsSchema,
  }),
}), ah(async (req, res) => {
  let source;
  let meta;
  try {
    source = detectSource(req.body.url);
    meta = await fetchMetadata(source);
  } catch (e) {
    throw badRequest(e.message);
  }
  if (source.platform !== 'direct' && !['mock', 'provider'].includes(env.ingest.driver))
    throw badRequest(`${source.platform} links need an authorized ingestion provider. Upload the file instead if you own it.`);
  if (meta.duration) await assertQuota(req.user.id, { minutes: meta.duration / 60 });
  else await assertQuota(req.user.id, {});
  if (req.body.folderId) await owned('folders', req.body.folderId, req.user.id);

  const project = await one(
    `INSERT INTO projects (user_id, folder_id, name, source_type, source_url, source_platform, rights_confirmed_at, settings,
                           title, creator, thumbnail_url, duration_sec)
     VALUES ($1,$2,$3,'url',$4,$5, now(), $6,$7,$8,$9,$10) RETURNING *`,
    [req.user.id, req.body.folderId || null, req.body.name || meta.title || 'Untitled project', source.url, source.platform,
      JSON.stringify(req.body.settings), meta.title, meta.creator, meta.thumbnail, meta.duration],
  );
  const sub = await getSubscription(req.user.id);
  await enqueue('process_project', { userId: req.user.id, projectId: project.id, priority: sub.plan.priority });
  res.status(201).json({ project: await presentProject(project) });
}));

// ───────────── Upload ─────────────
const upload = multer({
  dest: path.join(os.tmpdir(), 'clipnova-uploads'),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const okExt = /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(file.originalname);
    const okType = /^video\//.test(file.mimetype) || file.mimetype === 'application/octet-stream';
    cb(okExt && okType ? null : badRequest('Only video files (mp4, mov, m4v, webm, mkv, avi) are allowed.'), okExt && okType);
  },
});

r.post('/upload', heavyLimiter, upload.single('file'), ah(async (req, res) => {
  const file = req.file;
  if (!file) throw badRequest('No file uploaded (field name "file").');
  try {
    if (req.body.rightsConfirmed !== 'true') throw badRequest(rightsError);
    const settings = settingsSchema.parse(req.body.settings ? JSON.parse(req.body.settings) : {});
    // Never trust the extension: inspect the container with ffprobe.
    let meta;
    try {
      meta = await probe(file.path);
    } catch {
      throw badRequest('That file is not a readable video.');
    }
    if (!meta.hasVideo || !meta.duration) throw badRequest('That file has no video stream.');
    await assertQuota(req.user.id, { minutes: meta.duration / 60, storageBytes: file.size });
    const folderId = req.body.folderId || null;
    if (folderId) await owned('folders', folderId, req.user.id);

    const name = (req.body.name || file.originalname.replace(/\.[^.]+$/, '')).slice(0, 200);
    const project = await one(
      `INSERT INTO projects (user_id, folder_id, name, source_type, source_platform, rights_confirmed_at, settings, title, duration_sec, width, height)
       VALUES ($1,$2,$3,'upload','upload', now(), $4,$3,$5,$6,$7) RETURNING *`,
      [req.user.id, folderId, name, JSON.stringify(settings), meta.duration, meta.width, meta.height],
    );
    const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
    const key = `u/${req.user.id}/p/${project.id}/upload${ext}`;
    await storeFile({ key, srcPath: file.path, contentType: file.mimetype, userId: req.user.id, projectId: project.id, kind: 'source' });
    await query('UPDATE projects SET source_key=$2 WHERE id=$1', [project.id, key]);
    const sub = await getSubscription(req.user.id);
    await enqueue('process_project', { userId: req.user.id, projectId: project.id, priority: sub.plan.priority });
    res.status(201).json({ project: await presentProject({ ...project, source_key: key }) });
  } finally {
    await fsp.rm(file.path, { force: true });
  }
}));

// ───────────── CRUD ─────────────
r.get('/', validate({
  query: z.object({
    search: z.string().max(200).optional(),
    status: z.string().max(20).optional(),
    folderId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    offset: z.coerce.number().int().min(0).default(0),
  }),
}), ah(async (req, res) => {
  const { search, status, folderId, limit, offset } = req.query;
  const params = [req.user.id];
  const where = ['p.user_id=$1'];
  if (search) {
    params.push(`%${search}%`);
    where.push(`(p.name ILIKE $${params.length} OR p.title ILIKE $${params.length})`);
  }
  if (status === 'processing') {
    where.push(`p.status NOT IN ('ready','failed')`);
  } else if (status) {
    params.push(status);
    where.push(`p.status=$${params.length}`);
  }
  if (folderId) {
    params.push(folderId);
    where.push(`p.folder_id=$${params.length}`);
  }
  params.push(limit, offset);
  const rows = await many(
    `SELECT p.*, (SELECT COUNT(*)::int FROM clips c WHERE c.project_id=p.id) AS clip_count,
            (SELECT c.thumbnail_key FROM clips c WHERE c.project_id=p.id ORDER BY score DESC LIMIT 1) AS top_thumb,
            COUNT(*) OVER()::int AS total
       FROM projects p WHERE ${where.join(' AND ')}
      ORDER BY p.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  res.json({
    total: rows[0]?.total || 0,
    projects: await Promise.all(rows.map(async (p) => ({ ...(await presentProject(p)), clip_thumbnail_url: await signedUrl(p.top_thumb) }))),
  });
}));

r.get('/:id', ah(async (req, res) => {
  const p = await owned('projects', req.params.id, req.user.id);
  const clips = await many('SELECT * FROM clips WHERE project_id=$1 ORDER BY score DESC, created_at', [p.id]);
  const job = await one(`SELECT id, status, progress, step, error, updated_at FROM jobs WHERE project_id=$1 AND type='process_project' ORDER BY created_at DESC LIMIT 1`, [p.id]);
  const transcript = await one('SELECT language, provider, is_mock, length(text) AS chars FROM transcripts WHERE project_id=$1', [p.id]);
  res.json({ project: await presentProject(p), clips: await Promise.all(clips.map(presentClip)), job, transcript });
}));

r.get('/:id/transcript', ah(async (req, res) => {
  const p = await owned('projects', req.params.id, req.user.id);
  const t = await one('SELECT * FROM transcripts WHERE project_id=$1', [p.id]);
  res.json({ transcript: t });
}));

r.patch('/:id', validate({ body: z.object({ name: z.string().trim().min(1).max(200).optional(), folderId: z.string().uuid().nullable().optional() }) }), ah(async (req, res) => {
  const p = await owned('projects', req.params.id, req.user.id);
  if (req.body.folderId) await owned('folders', req.body.folderId, req.user.id);
  const row = await one(
    `UPDATE projects SET name=COALESCE($2,name), folder_id=CASE WHEN $3::boolean THEN $4::uuid ELSE folder_id END, updated_at=now()
      WHERE id=$1 RETURNING *`,
    [p.id, req.body.name ?? null, req.body.folderId !== undefined, req.body.folderId ?? null],
  );
  res.json({ project: await presentProject(row) });
}));

r.post('/:id/retry', heavyLimiter, ah(async (req, res) => {
  const p = await owned('projects', req.params.id, req.user.id);
  if (p.status !== 'failed') throw badRequest('Only failed projects can be retried.');
  await query(`UPDATE projects SET status='queued', progress=0, error=NULL WHERE id=$1`, [p.id]);
  const sub = await getSubscription(req.user.id);
  await enqueue('process_project', { userId: req.user.id, projectId: p.id, priority: sub.plan.priority });
  res.json({ ok: true });
}));

r.delete('/:id', ah(async (req, res) => {
  const p = await owned('projects', req.params.id, req.user.id);
  const keys = (await many('SELECT key FROM storage_objects WHERE project_id=$1', [p.id])).map((k) => k.key);
  await removeObjects(keys);
  await query('DELETE FROM projects WHERE id=$1', [p.id]);
  res.json({ ok: true });
}));

export default r;
