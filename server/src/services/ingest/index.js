/**
 * Video ingestion.
 *
 * We do NOT scrape or download from YouTube/Vimeo directly: that violates their Terms of Service
 * and can circumvent access controls. Instead:
 *   - Uploads (always supported)               -> the user's own file
 *   - Direct file links (.mp4, .webm ...)       -> fetched with SSRF protection + size cap
 *   - YouTube / Vimeo with INGEST_DRIVER=provider -> an authorized ingestion provider you have a licence
 *                                                 for returns a temporary download URL (contract in docs/ARCHITECTURE.md)
 *   - YouTube / Vimeo with INGEST_DRIVER=mock   -> DEV MOCK: synthesises a test-pattern video of the real
 *                                                 duration so the full pipeline can be exercised locally.
 * Metadata (title, thumbnail, creator, duration) comes from official endpoints: YouTube Data API / oEmbed.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { env } from '../../config/env.js';
import { safeFetch } from '../urlSafety.js';
import { storage } from '../storage/index.js';
import { ffmpeg } from '../video/ffmpeg.js';

const MAX_BYTES = env.maxUploadMb * 1024 * 1024;

function isoDurationToSec(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!m) return null;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

export async function fetchMetadata(source) {
  if (source.platform === 'youtube') {
    if (env.ingest.youtubeApiKey) {
      const r = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status&id=${source.id}&key=${env.ingest.youtubeApiKey}`,
      );
      const j = await r.json();
      const v = j.items?.[0];
      if (!v) throw new Error('Video not found, private, or unavailable.');
      if (v.status?.privacyStatus === 'private') throw new Error('This video is private.');
      return {
        title: v.snippet.title,
        creator: v.snippet.channelTitle,
        thumbnail: v.snippet.thumbnails?.maxres?.url || v.snippet.thumbnails?.high?.url,
        duration: isoDurationToSec(v.contentDetails.duration),
        license: v.status?.license,
      };
    }
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(source.url)}`);
    if (r.status === 401 || r.status === 403) throw new Error('This video is private or embedding is disabled.');
    if (!r.ok) throw new Error('Video not found or unavailable.');
    const j = await r.json();
    return { title: j.title, creator: j.author_name, thumbnail: `https://i.ytimg.com/vi/${source.id}/hqdefault.jpg`, duration: null };
  }
  if (source.platform === 'vimeo') {
    const r = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(source.url)}`);
    if (!r.ok) throw new Error('Vimeo video not found, private, or not embeddable.');
    const j = await r.json();
    return { title: j.title, creator: j.author_name, thumbnail: j.thumbnail_url, duration: j.duration || null };
  }
  // direct link: HEAD request (SSRF-safe) to check it is a video and within the size limit
  const r = await safeFetch(source.url, { method: 'HEAD' });
  if (!r.ok) throw new Error(`The link returned HTTP ${r.status}.`);
  const type = r.headers.get('content-type') || '';
  const len = parseInt(r.headers.get('content-length') || '0', 10);
  if (type && !/^(video\/|application\/octet-stream)/.test(type)) throw new Error('That link does not point to a video file.');
  if (len > MAX_BYTES) throw new Error(`File is larger than the ${env.maxUploadMb} MB limit.`);
  const name = decodeURIComponent(new URL(source.url).pathname.split('/').pop() || 'video');
  return { title: name.replace(/\.[^.]+$/, ''), creator: new URL(source.url).hostname, thumbnail: null, duration: null };
}

async function downloadWithLimit(url, dest, init) {
  const res = await safeFetch(url, { ...init, signal: AbortSignal.timeout(30 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`Download failed with HTTP ${res.status}.`);
  let bytes = 0;
  const limited = Readable.fromWeb(res.body).on('data', (chunk) => {
    bytes += chunk.length;
    if (bytes > MAX_BYTES) limited.destroy(new Error(`File exceeds ${env.maxUploadMb} MB limit.`));
  });
  await pipeline(limited, fs.createWriteStream(dest));
}

/** DEV MOCK: synthesises a stand-in video (test pattern + tone) so the pipeline can run without a licensed provider. */
async function synthesizeMock(dest, durationSec, title) {
  const d = Math.max(30, Math.min(durationSec || 240, 600));
  const label = `DEV MOCK SOURCE - ${String(title || '').replace(/[^\w\s-]/g, '').slice(0, 40)}`;
  await ffmpeg([
    '-f', 'lavfi', '-i', `testsrc2=size=1280x720:rate=30:duration=${d}`,
    '-f', 'lavfi', '-i', `sine=frequency=220:sample_rate=44100:duration=${d}`,
    '-vf', `drawbox=x=0:y=0:w=iw:h=60:color=black@0.6:t=fill`,
    '-metadata', `title=${label}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', dest,
  ]);
}

/**
 * Brings the source video to a local file for processing.
 * @returns {{ isMock: boolean }}
 */
export async function ingestToFile(project, dest) {
  if (project.source_type === 'upload') {
    await storage.downloadToFile(project.source_key, dest);
    return { isMock: false };
  }
  if (project.source_platform === 'direct') {
    await downloadWithLimit(project.source_url, dest);
    return { isMock: false };
  }
  // YouTube / Vimeo
  if (env.ingest.driver === 'provider') {
    if (!env.ingest.providerUrl) throw new Error('INGEST_PROVIDER_URL is not configured.');
    const r = await fetch(env.ingest.providerUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.ingest.providerKey}` },
      body: JSON.stringify({ url: project.source_url, platform: project.source_platform }),
      signal: AbortSignal.timeout(10 * 60_000),
    });
    if (!r.ok) throw new Error(`Ingestion provider error (${r.status}): ${(await r.text()).slice(0, 200)}`);
    const { downloadUrl } = await r.json();
    if (!downloadUrl) throw new Error('Ingestion provider did not return a downloadUrl.');
    await downloadWithLimit(downloadUrl, dest);
    return { isMock: false };
  }
  if (env.ingest.driver === 'mock') {
    await synthesizeMock(dest, project.duration_sec, project.title);
    return { isMock: true };
  }
  throw new Error(
    `${project.source_platform} links need an authorized ingestion provider (INGEST_DRIVER=provider). ` +
      'Upload the file directly instead, if you own it.',
  );
}

export async function cleanup(file) {
  await fsp.rm(file, { force: true });
}
