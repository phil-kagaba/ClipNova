/**
 * Speech-to-text with word timestamps.
 *   openai -> OpenAI audio transcription API (whisper-1), chunked to stay under the 25 MB upload limit
 *   mock   -> DEV MOCK: deterministic placeholder transcript (clearly flagged is_mock in the DB and UI)
 * Output shape: { language, text, segments: [{ start, end, text, words: [{ start, end, word }] }] }
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { ffmpeg } from '../video/ffmpeg.js';

const CHUNK_SEC = 20 * 60; // 20 min of 32 kbps mono mp3 ≈ 4.8 MB

async function transcribeOpenAI(audioPath, durationSec, workDir, language) {
  const segments = [];
  let detectedLang = language || 'en';
  for (let offset = 0; offset < durationSec; offset += CHUNK_SEC) {
    const chunk = path.join(workDir, `chunk_${offset}.mp3`);
    await ffmpeg(['-ss', String(offset), '-t', String(CHUNK_SEC), '-i', audioPath, '-ac', '1', '-ar', '16000', '-b:a', '32k', chunk]);
    const form = new FormData();
    form.append('file', new Blob([await fsp.readFile(chunk)], { type: 'audio/mpeg' }), 'audio.mp3');
    form.append('model', env.ai.transcriptionModel);
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'segment');
    form.append('timestamp_granularities[]', 'word');
    if (language && language !== 'auto') form.append('language', language);
    const r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.ai.openaiKey}` },
      body: form,
      signal: AbortSignal.timeout(15 * 60_000),
    });
    if (!r.ok) throw new Error(`Transcription failed (${r.status}): ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    detectedLang = j.language || detectedLang;
    const words = (j.words || []).map((w) => ({ start: w.start + offset, end: w.end + offset, word: w.word.trim() }));
    for (const s of j.segments || []) {
      const start = s.start + offset;
      const end = s.end + offset;
      segments.push({
        start, end, text: s.text.trim(),
        words: words.filter((w) => w.start >= start - 0.01 && w.start < end),
      });
    }
    await fsp.rm(chunk, { force: true });
  }
  return { language: detectedLang, text: segments.map((s) => s.text).join(' '), segments, provider: 'openai', isMock: false };
}

// ───────────── DEV MOCK ─────────────
const MOCK_LINES = [
  'Welcome back everyone, today we are talking about building once and sharing everywhere.',
  'Here is the biggest mistake I see creators make every single week.',
  'They spend ten hours on one video and then post it in exactly one place.',
  'What if that one video could become twenty short clips?',
  'The secret is not working harder, it is repurposing smarter.',
  'Let me show you the three step system I use.',
  'Step one, find the moments where your energy peaks.',
  'Step two, cut tight and keep the hook in the first three seconds.',
  'Step three, add captions because most people watch on mute.',
  'Honestly, this changed everything for my channel.',
  'We went from five thousand to a hundred thousand followers in six months.',
  'And the crazy part is we did not film a single extra minute.',
  'So why does this work so well?',
  'Because each platform rewards consistency more than perfection.',
  'If you remember one thing from this video, remember this.',
  'Your best content deserves more than one chance to be seen.',
  'Now let me answer the question everyone asks me.',
  'Do you need expensive gear? No, you really do not.',
  'Your phone and a clear message are enough to start today.',
  'Thanks for watching, and go repurpose something this week.',
];

function transcribeMock(durationSec) {
  const segments = [];
  let t = 0.5;
  let i = 0;
  while (t < durationSec - 2) {
    const line = MOCK_LINES[i % MOCK_LINES.length];
    const words = line.split(' ');
    const per = 0.38;
    const start = t;
    const w = words.map((word, k) => ({ start: +(t + k * per).toFixed(2), end: +(t + (k + 1) * per - 0.04).toFixed(2), word }));
    const end = +(t + words.length * per).toFixed(2);
    if (end > durationSec) break;
    segments.push({ start: +start.toFixed(2), end, text: line, words: w });
    t = end + 0.6;
    i++;
  }
  return { language: 'en', text: segments.map((s) => s.text).join(' '), segments, provider: 'mock', isMock: true };
}

export async function transcribe({ audioPath, durationSec, workDir, language }) {
  if (env.ai.transcriptionDriver === 'openai') {
    if (!env.ai.openaiKey) throw new Error('TRANSCRIPTION_DRIVER=openai but OPENAI_API_KEY is not set.');
    return transcribeOpenAI(audioPath, durationSec, workDir, language);
  }
  return transcribeMock(durationSec);
}
