import { one } from '../db/pool.js';
import { notFound } from '../utils/errors.js';
import { signedUrl } from '../services/storage/index.js';

/** Fetch a row only if it belongs to the user; otherwise 404 (never reveal existence). */
export async function owned(table, id, userId) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
  const row = await one(`SELECT * FROM ${table} WHERE id=$1 AND user_id=$2`, [id, userId]);
  if (!row) throw notFound();
  return row;
}

const slug = (s) => String(s || 'clip').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'clip';

export async function presentClip(c) {
  return {
    ...c,
    duration: +(c.end_sec - c.start_sec).toFixed(2),
    video_url: await signedUrl(c.render_key),
    download_url: c.render_key ? await signedUrl(c.render_key, { download: `${slug(c.title)}.mp4` }) : null,
    thumbnail_url: await signedUrl(c.thumbnail_key),
  };
}

export async function presentProject(p) {
  return {
    ...p,
    proxy_url: await signedUrl(p.proxy_key),
    thumbnail_url: p.thumbnail_url,
  };
}

export async function presentExport(e, title) {
  return {
    ...e,
    download_url: e.file_key ? await signedUrl(e.file_key, { download: `${slug(title)}-${e.resolution}p.mp4` }) : null,
    srt_url: e.srt_key ? await signedUrl(e.srt_key, { download: `${slug(title)}.srt` }) : null,
  };
}
