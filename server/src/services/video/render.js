/**
 * FFmpeg render pipeline for one clip:
 *   trim → crop to aspect (focus point / zoom) → scale → fade → burn ASS captions, watermark, intro/outro cards
 *   audio: high-pass + FFT denoise + EBU R128 loudness normalisation (−14 LUFS) + optional background music
 *
 * Subject tracking: crop.mode 'face' uses the focus point stored by detectSubject() (see subject.js).
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { buildAss, mergeEdits } from './captions.js';
import { ffmpeg } from './ffmpeg.js';

export const ASPECTS = { '9:16': [9, 16], '1:1': [1, 1], '16:9': [16, 9], '4:5': [4, 5] };

export function outputSize(aspect, resolution) {
  const [aw, ah] = ASPECTS[aspect] || ASPECTS['9:16'];
  // `resolution` is the length of the SHORT side (720p / 1080p)
  const short = resolution;
  let w;
  let h;
  if (aw <= ah) {
    w = short;
    h = Math.round((short * ah) / aw);
  } else {
    h = short;
    w = Math.round((short * aw) / ah);
  }
  return { width: w - (w % 2), height: h - (h % 2) };
}

const QUALITY = { high: 20, medium: 23, low: 27 };

export function videoFilter({ edits, width, height, duration, assFile }) {
  const [aw, ah] = ASPECTS[edits.aspect] || ASPECTS['9:16'];
  const A = (aw / ah).toFixed(6);
  const z = Math.max(1, Math.min(3, Number(edits.crop.zoom) || 1));
  const fx = Math.max(0, Math.min(1, Number(edits.crop.x ?? 0.5)));
  const fy = Math.max(0, Math.min(1, Number(edits.crop.y ?? 0.5)));
  const f = [
    `crop=w='trunc(min(iw\\,ih*${A})/${z}/2)*2':h='trunc(min(ih\\,iw/${A})/${z}/2)*2':x='(iw-ow)*${fx}':y='(ih-oh)*${fy}'`,
    `scale=${width}:${height}:flags=lanczos`,
    'setsar=1',
  ];
  if (edits.transition === 'fade' && duration > 2) {
    f.push('fade=t=in:st=0:d=0.25', `fade=t=out:st=${(duration - 0.3).toFixed(2)}:d=0.3`);
  }
  if (assFile) f.push(`subtitles=${assFile}`); // relative path; ffmpeg runs with cwd = workDir (avoids Windows path escaping)
  f.push('format=yuv420p');
  return f.join(',');
}

export function audioFilter(edits, duration) {
  const a = [];
  if (edits.audio.enhance) a.push('highpass=f=80');
  if (edits.audio.denoise) a.push('afftdn=nf=-25');
  if (edits.audio.normalize) a.push('loudnorm=I=-14:TP=-1.5:LRA=11');
  if (edits.transition === 'fade' && duration > 2) a.push('afade=t=in:st=0:d=0.2', `afade=t=out:st=${(duration - 0.3).toFixed(2)}:d=0.3`);
  return a.join(',') || 'anull';
}

/**
 * @param {object} o
 * @param {string} o.sourcePath    local source video
 * @param {object} o.clip          { start_sec, end_sec, edits, captions }
 * @param {string} o.outPath       absolute output path (.mp4)
 * @param {string} o.workDir       absolute working dir (ASS file is written here)
 * @param {number} o.resolution    720 | 1080 (short side)
 * @param {string} [o.quality]     high | medium | low
 * @param {number} [o.maxBitrateK] optional bitrate cap in kbps
 * @param {string} [o.watermark]   forced watermark (plan restriction)
 * @param {string} [o.musicPath]   local background music file
 * @param {boolean}[o.hasAudio]
 */
export async function renderClip(o) {
  const edits = mergeEdits(o.clip.edits);
  const start = Number(o.clip.start_sec);
  const duration = +(Number(o.clip.end_sec) - start).toFixed(3);
  const { width, height } = outputSize(edits.aspect, o.resolution);

  const assName = `${path.basename(o.outPath, '.mp4')}.ass`;
  await fsp.writeFile(
    path.join(o.workDir, assName),
    buildAss({ width, height, cues: o.clip.captions || [], edits, duration, watermark: o.watermark }),
  );

  const args = ['-ss', String(start), '-t', String(duration), '-i', o.sourcePath];
  const music = edits.audio.music && o.musicPath;
  if (music) args.push('-stream_loop', '-1', '-i', o.musicPath);

  const vf = videoFilter({ edits, width, height, duration, assFile: assName });
  const af = audioFilter(edits, duration);
  if (o.hasAudio === false) {
    args.push('-vf', vf, '-an');
  } else if (music) {
    const vol = Math.max(0, Math.min(1, Number(edits.audio.music.volume ?? 0.15)));
    args.push(
      '-filter_complex',
      `[0:v]${vf}[v];[0:a]${af}[voice];[1:a]volume=${vol},atrim=0:${duration}[bg];[voice][bg]amix=inputs=2:duration=first:dropout_transition=0[a]`,
      '-map', '[v]', '-map', '[a]',
    );
  } else {
    args.push('-vf', vf, '-af', af);
  }

  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(QUALITY[o.quality] || QUALITY.high), '-profile:v', 'high');
  if (o.maxBitrateK) args.push('-maxrate', `${o.maxBitrateK}k`, '-bufsize', `${o.maxBitrateK * 2}k`);
  if (o.hasAudio !== false) args.push('-c:a', 'aac', '-b:a', '160k', '-ar', '48000');
  args.push('-movflags', '+faststart', '-r', '30', '-t', String(duration), o.outPath);

  await ffmpeg(args, { cwd: o.workDir, onProgress: (t) => o.onProgress?.(Math.min(1, t / duration)) });
  return { width, height, duration };
}

export async function extractThumbnail({ sourcePath, atSec, outPath, aspect = '9:16', crop }) {
  const edits = mergeEdits({ aspect, crop, transition: 'none' });
  const { width, height } = outputSize(edits.aspect, 540);
  await ffmpeg(['-ss', String(Math.max(0, atSec)), '-i', sourcePath, '-frames:v', '1', '-vf', videoFilter({ edits, width, height, duration: 0 }), '-q:v', '3', outPath]);
}

export async function extractAudio(sourcePath, outPath) {
  await ffmpeg(['-i', sourcePath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', outPath]);
}

const MAX_PREVIEW_BITRATE = 8_000_000;

/** True when browsers can already play and stream the stored source, so no proxy encode is needed. */
export function canPreviewSource(meta, key) {
  return /\.(mp4|m4v)$/i.test(key || '')
    && meta.formatName.split(',').includes('mp4')
    && meta.videoCodec === 'h264' && meta.pixFmt === 'yuv420p'
    && (!meta.hasAudio || ['aac', 'mp3'].includes(meta.audioCodec))
    && Math.max(meta.width, meta.height) <= 1920
    && meta.bitRate > 0 && meta.bitRate <= MAX_PREVIEW_BITRATE;
}

/** Slow machines encode below real time, so allow 4x the video's length (minimum 1 hour). */
export const proxyTimeoutMs = (duration) => Math.max(60 * 60_000, Math.round((duration || 0) * 4000));

/**
 * 720p preview proxy for the browser editor. Audio is loudness-normalised (like the final render)
 * so quiet sources are audible in the live preview.
 */
export async function makeProxy(sourcePath, outPath, onProgress, duration) {
  await ffmpeg(
    ['-i', sourcePath, '-vf', "scale='min(1280,iw)':-2", '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
      '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-movflags', '+faststart', outPath],
    { onProgress: (t) => onProgress?.(duration ? t / duration : 0), timeoutMs: proxyTimeoutMs(duration) },
  );
}
