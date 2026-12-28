/**
 * Moment detection + social copy generation.
 *   anthropic -> Claude reads the timestamped transcript and returns ranked clip candidates with
 *                titles, descriptions, hashtags, CTA and per-platform copy (structured JSON output).
 *   mock      -> DEV MOCK: keyword/structure heuristic. No AI. Results are flagged is_ai_mock.
 * Either way, boundaries are snapped to sentence/segment edges so nothing is cut mid-sentence.
 */
import Anthropic from '@anthropic-ai/sdk';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { overlaps, snapToSegments, transcriptForPrompt } from './boundaries.js';

export const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'facebook', 'linkedin', 'x'];

const platformCopySchema = {
  type: 'object',
  additionalProperties: false,
  required: PLATFORMS,
  properties: Object.fromEntries(PLATFORMS.map((p) => [p, { type: 'string' }])),
};

const CLIPS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['clips'],
  properties: {
    clips: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end', 'title', 'description', 'hashtags', 'cta', 'reason', 'category', 'score', 'highlight_words', 'platform_copy', 'thumbnail_time'],
        properties: {
          start: { type: 'number', description: 'Clip start in seconds, at a segment start' },
          end: { type: 'number', description: 'Clip end in seconds, at a segment end' },
          title: { type: 'string' },
          description: { type: 'string' },
          hashtags: { type: 'array', items: { type: 'string' } },
          cta: { type: 'string' },
          reason: { type: 'string' },
          category: { type: 'string', enum: ['insightful', 'funny', 'emotional', 'controversial', 'story', 'how-to', 'inspirational', 'surprising'] },
          score: { type: 'integer', description: '0-100 estimated engagement' },
          highlight_words: { type: 'array', items: { type: 'string' } },
          platform_copy: platformCopySchema,
          thumbnail_time: { type: 'number', description: 'Seconds into the source for the thumbnail frame' },
        },
      },
    },
  },
};

const SYSTEM = `You are an expert short-form video editor and social media strategist.
You receive a timestamped transcript of a long video. Find the moments most likely to perform as standalone short videos on TikTok, YouTube Shorts and Instagram Reels.

How to choose moments:
- A strong clip has a hook in its first 3 seconds (a bold claim, question, surprising number, conflict or emotion) and a payoff before it ends.
- It must make sense without the rest of the video. Never start mid-thought or end before the point lands.
- Start each clip at the start time of a transcript line and end it at the end time of a transcript line.
- Prefer variety: different topics and categories across clips. Clips must not overlap.
- Score honestly from 0-100: 85+ only for moments with a clear hook, payoff and broad appeal.

Copy:
- title: under 70 characters, curiosity-driven, no clickbait that the clip does not deliver.
- description: 1-2 sentences.
- hashtags: 3-6, lowercase, without the # symbol, relevant to the clip.
- cta: one short call to action.
- highlight_words: 3-8 important words that literally appear in the clip, to emphasise in captions.
- platform_copy: a ready-to-paste caption tailored to each platform's norms (LinkedIn professional, X under 260 chars, TikTok casual).
- Write copy in the transcript's language.`;

let client;
const claude = () => (client ||= new Anthropic({ apiKey: env.ai.anthropicKey }));

async function analyzeWithClaude({ segments, title, count, minSec, maxSec, language }) {
  const response = await claude().beta.messages.create({
    model: env.ai.anthropicModel,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: CLIPS_SCHEMA } },
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content:
          `Video title: ${title || 'Untitled'}\nLanguage: ${language}\n` +
          `Return up to ${count} clips, each between ${minSec} and ${maxSec} seconds long, best first.\n\n` +
          `<transcript>\n${transcriptForPrompt(segments)}\n</transcript>`,
      },
    ],
  });
  if (response.stop_reason === 'refusal') {
    throw new Error(`The AI declined to analyse this video (${response.stop_details?.category || 'policy'}).`);
  }
  if (response.stop_reason === 'max_tokens') logger.warn('clip analysis hit max_tokens; output may be truncated');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const parsed = JSON.parse(text);
  return { clips: parsed.clips, isMock: false, usage: response.usage };
}

// ───────────── DEV MOCK heuristic ─────────────
const HOOKS = /\b(secret|mistake|never|always|why|how|crazy|honestly|truth|biggest|best|worst|remember|changed|question|stop|everyone|nobody)\b/i;
const STOP = new Set('the a an and or but to of in on for is are was were it this that you your we i my our they be with at as so do does not if what just really have has from one'.split(' '));

function analyzeMock({ segments, count, minSec, maxSec }) {
  const target = (minSec + maxSec) / 2;
  const candidates = [];
  for (let i = 0; i < segments.length; i++) {
    let j = i;
    while (j < segments.length - 1 && segments[j].end - segments[i].start < target) j++;
    const win = segments.slice(i, j + 1);
    const text = win.map((s) => s.text).join(' ');
    let score = 40;
    if (HOOKS.test(win[0].text)) score += 20;
    if (/\?/.test(win[0].text)) score += 10;
    score += Math.min(15, (text.match(/\d+|!/g) || []).length * 5);
    score += Math.min(10, (text.match(HOOKS) || []).length * 3);
    candidates.push({ start: win[0].start, end: win[win.length - 1].end, text, score: Math.min(97, score) });
  }
  candidates.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of candidates) {
    if (picked.length >= count) break;
    if (!picked.some((p) => overlaps(p, c))) picked.push(c);
  }
  return {
    isMock: true,
    clips: picked.map((c) => {
      const first = c.text.split(/(?<=[.!?])\s/)[0].replace(/[.!?]$/, '');
      const freq = {};
      for (const w of c.text.toLowerCase().match(/[a-z]{4,}/g) || []) if (!STOP.has(w)) freq[w] = (freq[w] || 0) + 1;
      const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).map(([w]) => w);
      const title = first.length > 68 ? `${first.slice(0, 65)}…` : first;
      return {
        start: c.start,
        end: c.end,
        title,
        description: c.text.slice(0, 160),
        hashtags: [...top.slice(0, 3), 'shorts', 'contentcreator'],
        cta: 'Follow for more.',
        reason: '[DEV MOCK] Picked by keyword heuristic, not AI.',
        category: /\?/.test(c.text) ? 'how-to' : 'insightful',
        score: c.score,
        highlight_words: top.slice(0, 5),
        platform_copy: Object.fromEntries(PLATFORMS.map((p) => [p, `${title} ${top.slice(0, 3).map((t) => `#${t}`).join(' ')}`])),
        thumbnail_time: c.start + 1,
      };
    }),
  };
}

/**
 * @returns {{ clips: Array, isMock: boolean }} clips sorted best-first, boundaries snapped, no overlaps.
 */
export async function findClips({ segments, title, count = 6, minSec = 20, maxSec = 60, language = 'en' }) {
  if (!segments.length) throw new Error('The transcript is empty; no speech was detected.');
  let result;
  if (env.ai.analysisDriver === 'anthropic') {
    if (!env.ai.anthropicKey) throw new Error('ANALYSIS_DRIVER=anthropic but ANTHROPIC_API_KEY is not set.');
    result = await analyzeWithClaude({ segments, title, count, minSec, maxSec, language });
  } else {
    result = analyzeMock({ segments, count, minSec, maxSec });
  }
  const clips = [];
  for (const c of result.clips.sort((a, b) => b.score - a.score)) {
    const snapped = snapToSegments(segments, c.start, c.end, { min: minSec * 0.75, max: maxSec * 1.1 });
    const clip = {
      ...c,
      ...snapped,
      score: Math.max(0, Math.min(100, Math.round(c.score))),
      hashtags: [...new Set((c.hashtags || []).map((h) => h.replace(/^#/, '').replace(/\s+/g, '').toLowerCase()).filter(Boolean))].slice(0, 8),
    };
    if (!clips.some((p) => overlaps(p, clip))) clips.push(clip);
    if (clips.length >= count) break;
  }
  return { clips, isMock: result.isMock };
}

/** Regenerate copy for a single (possibly user-trimmed) clip. */
export async function regenerateCopy({ segments, start, end, title }) {
  const inside = segments.filter((s) => s.end > start && s.start < end);
  const { clips, isMock } = await findClips({
    segments: inside, title, count: 1, minSec: Math.max(1, (end - start) * 0.5), maxSec: (end - start) * 1.2,
  });
  return { copy: clips[0], isMock };
}
