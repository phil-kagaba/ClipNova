/**
 * Background worker: runs separately from the API (`npm run worker`), scales horizontally.
 * Jobs: process_project (ingest → transcribe → analyse → cut/crop/caption/enhance → thumbnails),
 *       export_clip (final render at chosen resolution + SRT), publish (official API upload).
 */
import { Worker } from 'bullmq';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { env } from '../config/env.js';
import { many, one, query } from '../db/pool.js';
import { logger } from '../utils/logger.js';
import { QUEUE_NAME, redis, updateJob } from './index.js';
import { ingestToFile } from '../services/ingest/index.js';
import { probe } from '../services/video/ffmpeg.js';
import { canPreviewSource, extractAudio, extractThumbnail, makeProxy, renderClip } from '../services/video/render.js';
import { detectSubject } from '../services/video/subject.js';
import { transcribe } from '../services/transcription/index.js';
import { findClips } from '../services/analysis/index.js';
import { buildCaptionCues, toSrt } from '../services/analysis/boundaries.js';
import { DEFAULT_EDITS } from '../services/video/captions.js';
import { storage, storeBuffer, storeFile } from '../services/storage/index.js';
import { addUsage, getSubscription, getUsage } from '../services/billing.js';
import { sendEmail, templates } from '../services/email/index.js';
import { uploadToYoutube } from '../services/publishing/index.js';

const tmpRoot = path.join(os.tmpdir(), 'clipnova');

async function withWorkDir(id, fn) {
  const dir = path.join(tmpRoot, id);
  await fsp.mkdir(dir, { recursive: true });
  try {
    return await fn(dir);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function setProject(id, fields) {
  const sets = [];
  const vals = [id];
  for (const [k, v] of Object.entries(fields)) {
    vals.push(v);
    sets.push(`${k}=$${vals.length}`);
  }
  await query(`UPDATE projects SET ${sets.join(', ')}, updated_at=now() WHERE id=$1`, vals);
}

/** Make sure the source video exists locally (download from storage). */
async function localSource(project, dir) {
  const p = path.join(dir, 'source.mp4');
  await storage.downloadToFile(project.source_key, p);
  return p;
}

// ───────────── process_project ─────────────
async function processProject(job) {
  const { jobRowId, projectId, userId } = job.data;
  const project = await one('SELECT * FROM projects WHERE id=$1', [projectId]);
  if (!project) throw new Error('Project was deleted.');
  const settings = project.settings || {};
  const progress = async (status, pct, step) => {
    await setProject(projectId, { status, progress: Math.round(pct) });
    await updateJob(jobRowId, { status: 'active', progress: Math.round(pct), step: step || status });
    await job.updateProgress(Math.round(pct));
  };

  return withWorkDir(jobRowId, async (dir) => {
    // 1. Ingest
    await progress('ingesting', 3, 'Retrieving video');
    const src = path.join(dir, 'source.mp4');
    const { isMock } = await ingestToFile(project, src);
    const meta = await probe(src);
    if (!meta.hasVideo) throw new Error('The file has no video stream.');
    if (!meta.duration || meta.duration < 5) throw new Error('Video is too short to repurpose (minimum 5 seconds).');

    const sub = await getSubscription(userId);
    const usage = await getUsage(userId, sub);
    const minutes = meta.duration / 60;
    if (usage.minutes_used + minutes > sub.plan.monthly_minutes) {
      throw new Error(`This video is ${minutes.toFixed(1)} min but your plan has ${(sub.plan.monthly_minutes - usage.minutes_used).toFixed(1)} min left this month.`);
    }

    let sourceKey = project.source_key;
    if (project.source_type !== 'upload') {
      sourceKey = `u/${userId}/p/${projectId}/source.mp4`;
      await storeFile({ key: sourceKey, srcPath: src, contentType: 'video/mp4', userId, projectId, kind: 'source' });
    }
    await setProject(projectId, { duration_sec: meta.duration, width: meta.width, height: meta.height, source_key: sourceKey, is_mock_source: isMock });

    await progress('ingesting', 8, 'Preparing preview');
    let proxyKey = sourceKey;
    if (!canPreviewSource(meta, sourceKey)) {
      const proxy = path.join(dir, 'proxy.mp4');
      let shown = -1;
      let saving = Promise.resolve();
      await makeProxy(src, proxy, (f) => {
        const pct = Math.floor(Math.min(1, f) * 100);
        if (pct <= shown) return; // ffmpeg reports several times a second; save whole percents only
        shown = pct;
        saving = saving
          .then(() => progress('ingesting', 8 + pct / 10, `Creating preview proxy (${pct}%)`))
          .catch((e) => logger.warn({ err: e }, 'progress update failed'));
      }, meta.duration);
      await saving; // a late write must not overwrite the next step's status
      proxyKey = `u/${userId}/p/${projectId}/proxy.mp4`;
      await storeFile({ key: proxyKey, srcPath: proxy, contentType: 'video/mp4', userId, projectId, kind: 'proxy' });
    }
    await setProject(projectId, { proxy_key: proxyKey });

    // 2. Transcribe
    let transcript = await one('SELECT * FROM transcripts WHERE project_id=$1', [projectId]);
    if (!transcript) {
      await progress('transcribing', 20, 'Extracting audio');
      if (!meta.hasAudio) throw new Error('The video has no audio track to transcribe.');
      const audio = path.join(dir, 'audio.mp3');
      await extractAudio(src, audio);
      await progress('transcribing', 25, 'Transcribing speech');
      const t = await transcribe({ audioPath: audio, durationSec: meta.duration, workDir: dir, language: settings.language });
      await query(
        `INSERT INTO transcripts (project_id, language, provider, is_mock, text, segments) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (project_id) DO UPDATE SET language=EXCLUDED.language, provider=EXCLUDED.provider, is_mock=EXCLUDED.is_mock, text=EXCLUDED.text, segments=EXCLUDED.segments`,
        [projectId, t.language, t.provider, t.isMock, t.text, JSON.stringify(t.segments)],
      );
      transcript = { language: t.language, segments: t.segments };
    }

    // 3. Analyse
    await progress('analyzing', 45, 'Finding the best moments');
    const target = Number(settings.clipDuration) || 45;
    const remainingClips = Math.max(0, sub.plan.monthly_clips - usage.clips_used);
    const count = Math.min(Number(settings.clipCount) || 6, remainingClips);
    if (count === 0) throw new Error('Monthly clip limit reached. Upgrade your plan to generate more clips.');
    const { clips, isMock: aiMock } = await findClips({
      segments: transcript.segments, title: project.title, count,
      minSec: Math.round(target * 0.66), maxSec: Math.round(target * 1.34), language: transcript.language,
    });
    if (!clips.length) throw new Error('No suitable moments were found in this video.');

    // 4. Create clips, thumbnails and first renders
    await query(`DELETE FROM clips WHERE project_id=$1 AND duplicated_from IS NULL`, [projectId]);
    const resolution = Math.min(720, sub.plan.max_export_resolution);
    const watermark = sub.plan.watermark ? env.appName : null;
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      const base = 55 + (i / clips.length) * 43;
      await progress('rendering', base, `Rendering clip ${i + 1} of ${clips.length}`);
      const focus = await detectSubject({ videoPath: src, start: c.start, end: c.end });
      const edits = {
        ...DEFAULT_EDITS,
        aspect: settings.aspect || '9:16',
        crop: { ...DEFAULT_EDITS.crop, x: focus.x, y: focus.y, mode: 'center' },
        captions: { ...DEFAULT_EDITS.captions, template: settings.captionTemplate || 'modern', enabled: settings.captions !== false },
      };
      const captions = buildCaptionCues(transcript.segments, c.start, c.end, { maxWords: 4, highlight: c.highlight_words });
      const row = await one(
        `INSERT INTO clips (project_id, user_id, title, description, hashtags, cta, platform_copy, reason, category, score,
                            start_sec, end_sec, edits, captions, status, is_ai_mock)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'rendering',$15) RETURNING *`,
        [projectId, userId, c.title, c.description, c.hashtags, c.cta, JSON.stringify(c.platform_copy || {}), c.reason, c.category, c.score,
          c.start, c.end, JSON.stringify(edits), JSON.stringify(captions), aiMock],
      );
      // thumbnail
      const thumb = path.join(dir, `${row.id}.jpg`);
      const tAt = c.thumbnail_time > c.start && c.thumbnail_time < c.end ? c.thumbnail_time : c.start + Math.min(2, (c.end - c.start) / 2);
      await extractThumbnail({ sourcePath: src, atSec: tAt, outPath: thumb, aspect: edits.aspect, crop: edits.crop });
      const thumbKey = `u/${userId}/p/${projectId}/clips/${row.id}.jpg`;
      await storeFile({ key: thumbKey, srcPath: thumb, contentType: 'image/jpeg', userId, projectId, kind: 'thumbnail' });
      // first render
      const out = path.join(dir, `${row.id}.mp4`);
      try {
        await renderClip({
          sourcePath: src, clip: row, outPath: out, workDir: dir, resolution, quality: 'medium', watermark, hasAudio: meta.hasAudio,
          onProgress: (f) => job.updateProgress(Math.round(base + f * (43 / clips.length))),
        });
        const key = `u/${userId}/p/${projectId}/clips/${row.id}.mp4`;
        await storeFile({ key, srcPath: out, contentType: 'video/mp4', userId, projectId, kind: 'clip' });
        await query(`UPDATE clips SET status='ready', render_key=$2, thumbnail_key=$3, updated_at=now() WHERE id=$1`, [row.id, key, thumbKey]);
      } catch (e) {
        logger.error({ err: e, clip: row.id }, 'clip render failed');
        await query(`UPDATE clips SET status='failed', render_error=$2, thumbnail_key=$3 WHERE id=$1`, [row.id, e.message.slice(0, 500), thumbKey]);
      }
      await fsp.rm(out, { force: true });
    }

    await addUsage(userId, { minutes, clips: clips.length, credits: aiMock ? 0 : clips.length + 1 });
    await progress('ready', 100, 'Done');
    await setProject(projectId, { error: null });

    const user = await one('SELECT email, preferences FROM users WHERE id=$1', [userId]);
    if (user.preferences?.emailNotifications !== false) {
      const mail = templates.projectReady(project.name, `${env.appUrl}/app/projects/${projectId}`);
      await sendEmail({ to: user.email, ...mail }).catch((e) => logger.warn({ err: e }, 'notify email failed'));
    }
    return { clips: clips.length };
  });
}

// ───────────── export_clip ─────────────
async function renderExport(exportId, onProgress) {
  const ex = await one(
    `SELECT e.*, c.start_sec, c.end_sec, c.edits, c.captions, c.title, c.project_id, p.source_key, p.user_id AS owner
       FROM exports e JOIN clips c ON c.id=e.clip_id JOIN projects p ON p.id=c.project_id WHERE e.id=$1`,
    [exportId],
  );
  if (!ex) throw new Error('Export not found.');
  await query(`UPDATE exports SET status='rendering' WHERE id=$1`, [exportId]);
  const sub = await getSubscription(ex.user_id);
  return withWorkDir(`export-${exportId}`, async (dir) => {
    const src = await localSource({ source_key: ex.source_key }, dir);
    const meta = await probe(src);
    const out = path.join(dir, 'export.mp4');
    await renderClip({
      sourcePath: src, clip: ex, outPath: out, workDir: dir,
      resolution: Math.min(ex.resolution, sub.plan.max_export_resolution), quality: ex.quality,
      maxBitrateK: ex.quality === 'low' ? 2500 : undefined,
      watermark: sub.plan.watermark ? env.appName : null, hasAudio: meta.hasAudio, onProgress,
    });
    const key = `u/${ex.user_id}/p/${ex.project_id}/exports/${exportId}.mp4`;
    const { size } = await storeFile({ key, srcPath: out, contentType: 'video/mp4', userId: ex.user_id, projectId: ex.project_id, kind: 'export' });
    const srtKey = `u/${ex.user_id}/p/${ex.project_id}/exports/${exportId}.srt`;
    await storeBuffer({ key: srtKey, buf: Buffer.from(toSrt(ex.captions || []), 'utf8'), contentType: 'application/x-subrip', userId: ex.user_id, projectId: ex.project_id, kind: 'srt' });
    await query(`UPDATE exports SET status='ready', file_key=$2, srt_key=$3, size_bytes=$4, completed_at=now() WHERE id=$1`, [exportId, key, srtKey, size]);
    await addUsage(ex.user_id, { exports: 1 });
    return { key, localPath: out };
  });
}

async function exportClip(job) {
  const { jobRowId, refId } = job.data;
  await updateJob(jobRowId, { status: 'active', step: 'Rendering export' });
  await renderExport(refId, (f) => job.updateProgress(Math.round(f * 100)));
}

// ───────────── publish ─────────────
async function publish(job) {
  const { jobRowId, refId } = job.data;
  const pub = await one(`SELECT * FROM publications WHERE id=$1`, [refId]);
  if (!pub || pub.status === 'canceled') return;
  await query(`UPDATE publications SET status='publishing', updated_at=now() WHERE id=$1`, [refId]);
  await updateJob(jobRowId, { status: 'active', step: 'Rendering for upload' });
  const clip = await one(`SELECT * FROM clips WHERE id=$1`, [pub.clip_id]);
  const sub = await getSubscription(pub.user_id);
  const ex = await one(
    `INSERT INTO exports (clip_id, user_id, resolution, quality) VALUES ($1,$2,$3,'high') RETURNING id`,
    [clip.id, pub.user_id, sub.plan.max_export_resolution],
  );
  await renderExport(ex.id, (f) => job.updateProgress(Math.round(f * 70)));
  const exRow = await one(`SELECT file_key FROM exports WHERE id=$1`, [ex.id]);
  await withWorkDir(`pub-${refId}`, async (dir) => {
    const file = path.join(dir, 'upload.mp4');
    await storage.downloadToFile(exRow.file_key, file);
    await updateJob(jobRowId, { step: 'Uploading to YouTube' });
    const res = await uploadToYoutube({
      accountId: pub.social_account_id, filePath: file, title: pub.title || clip.title,
      description: pub.description || `${clip.description}\n\n${clip.hashtags.map((h) => `#${h}`).join(' ')}`,
      tags: clip.hashtags, privacy: pub.privacy, publishAt: pub.scheduled_at,
    });
    await query(
      `UPDATE publications SET status=$2, external_id=$3, external_url=$4, error=NULL, updated_at=now() WHERE id=$1`,
      [refId, pub.scheduled_at && new Date(pub.scheduled_at) > new Date() ? 'scheduled' : 'published', res.id, res.url],
    );
  });
}

const handlers = { process_project: processProject, export_clip: exportClip, publish };

async function onFailed(job, err) {
  if (!job) return;
  // BullMQ never retries UnrecoverableError (e.g. a job that stalled too often), whatever attempts are left.
  const final = err.name === 'UnrecoverableError' || job.attemptsMade >= (job.opts.attempts || 1);
  logger.error({ err, job: job.name, id: job.id, final }, 'job failed');
  if (!final) return;
  const { jobRowId, projectId, refId } = job.data;
  await updateJob(jobRowId, { status: 'failed', error: err.message.slice(0, 1000) });
  if (job.name === 'process_project') await setProject(projectId, { status: 'failed', error: err.message.slice(0, 1000) });
  if (job.name === 'export_clip') await query(`UPDATE exports SET status='failed', error=$2 WHERE id=$1`, [refId, err.message.slice(0, 500)]);
  if (job.name === 'publish') await query(`UPDATE publications SET status='failed', error=$2, updated_at=now() WHERE id=$1`, [refId, err.message.slice(0, 500)]);
}

export function startWorker() {
  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const h = handlers[job.name];
      if (!h) throw new Error(`Unknown job type ${job.name}`);
      const result = await h(job);
      await updateJob(job.data.jobRowId, { status: 'completed', progress: 100, step: 'Done' });
      return result;
    },
    { connection: redis(), concurrency: env.workerConcurrency, lockDuration: 120_000, maxStalledCount: 3 },
  );
  worker.on('failed', (job, err) => onFailed(job, err).catch((e) => logger.error(e)));
  worker.on('ready', () => logger.info(`worker ready (concurrency ${env.workerConcurrency})`));
  return worker;
}

// Mark jobs orphaned by a crash (stuck in "active" for > 2h) as failed on start-up.
async function sweepStale() {
  const stale = await many(`UPDATE jobs SET status='failed', error='Worker restarted' WHERE status='active' AND updated_at < now() - interval '2 hours' RETURNING project_id`);
  for (const s of stale) if (s.project_id) await setProject(s.project_id, { status: 'failed', error: 'Processing was interrupted. Retry the project.' });
}

if (process.argv[1]?.endsWith('worker.js')) {
  await sweepStale();
  const w = startWorker();
  const shutdown = async () => {
    logger.info('worker shutting down');
    await w.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
