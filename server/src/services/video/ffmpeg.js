import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { env } from '../../config/env.js';

const require = createRequire(import.meta.url);

function resolveBinary(configured, pkg, fallback) {
  if (configured) return configured;
  try {
    const mod = require(pkg);
    const p = typeof mod === 'string' ? mod : mod?.path;
    if (p) return p;
  } catch {
    /* optional dependency missing */
  }
  return fallback;
}

export const FFMPEG = resolveBinary(env.ffmpegPath, 'ffmpeg-static', 'ffmpeg');
export const FFPROBE = resolveBinary(env.ffprobePath, 'ffprobe-static', 'ffprobe');

/** Run a binary; resolves with stdout, rejects with the stderr tail. onProgress(seconds) parses ffmpeg time=. */
export function run(bin, args, { onProgress, timeoutMs = 60 * 60_000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, cwd });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => {
      const s = d.toString();
      err = (err + s).slice(-8000);
      if (onProgress) {
        const m = s.match(/time=(\d+):(\d+):(\d+\.\d+)/);
        if (m) onProgress(+m[1] * 3600 + +m[2] * 60 + +m[3]);
      }
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Failed to start ${bin}: ${e.message}. Install FFmpeg or set FFMPEG_PATH/FFPROBE_PATH.`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`${bin.split(/[\\/]/).pop()} exited with ${code}: ${err.split('\n').slice(-6).join(' ').trim()}`));
    });
  });
}

export const ffmpeg = (args, opts) => run(FFMPEG, ['-hide_banner', '-y', ...args], opts);

export async function probe(file) {
  const json = JSON.parse(await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]));
  const video = json.streams.find((s) => s.codec_type === 'video');
  const audio = json.streams.find((s) => s.codec_type === 'audio');
  return {
    duration: parseFloat(json.format?.duration || video?.duration || 0),
    width: video?.width || 0,
    height: video?.height || 0,
    hasVideo: !!video,
    hasAudio: !!audio,
    formatName: json.format?.format_name || '',
    videoCodec: video?.codec_name || '',
    audioCodec: audio?.codec_name || '',
    pixFmt: video?.pix_fmt || '',
    bitRate: parseInt(json.format?.bit_rate || '0', 10),
    size: parseInt(json.format?.size || '0', 10),
  };
}
