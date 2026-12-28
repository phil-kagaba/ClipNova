/**
 * Pure helpers for clip boundaries and captions (unit tested in test/boundaries.test.js).
 */

/** Snap a proposed [start,end] to transcript segment boundaries so sentences are never cut mid-way. */
export function snapToSegments(segments, start, end, { min = 10, max = 90 } = {}) {
  if (!segments.length) return { start, end };
  // start: beginning of the segment that contains / follows `start`
  let s = segments.find((seg) => seg.end > start) || segments[0];
  // end: end of the segment that contains `end` (finish the sentence)
  let e = [...segments].reverse().find((seg) => seg.start < end) || segments[segments.length - 1];
  let startSec = s.start;
  let endSec = Math.max(e.end, startSec + 1);
  // too long: drop trailing segments
  if (endSec - startSec > max) {
    const fit = segments.filter((seg) => seg.start >= startSec && seg.end <= startSec + max);
    endSec = fit.length ? fit[fit.length - 1].end : startSec + max;
  }
  // too short: extend with following segments
  if (endSec - startSec < min) {
    const next = segments.filter((seg) => seg.start >= endSec - 0.01);
    for (const seg of next) {
      if (seg.end - startSec > max) break;
      endSec = seg.end;
      if (endSec - startSec >= min) break;
    }
  }
  // tiny padding so the first/last syllable is not clipped
  return { start: Math.max(0, +(startSec - 0.15).toFixed(3)), end: +(endSec + 0.25).toFixed(3) };
}

export function overlaps(a, b) {
  return Math.min(a.end, b.end) - Math.max(a.start, b.start) > 0.25 * Math.min(a.end - a.start, b.end - b.start);
}

/** Build caption cues (relative to clip start) from word timestamps, max N words per cue. */
export function buildCaptionCues(segments, start, end, { maxWords = 4, highlight = [] } = {}) {
  const hl = new Set(highlight.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')));
  const words = segments.flatMap((s) => s.words || []).filter((w) => w.start >= start - 0.05 && w.end <= end + 0.05);
  const cues = [];
  for (let i = 0; i < words.length; i += maxWords) {
    const group = words.slice(i, i + maxWords);
    cues.push({
      start: +Math.max(0, group[0].start - start).toFixed(3),
      end: +(group[group.length - 1].end - start).toFixed(3),
      text: group.map((w) => w.word).join(' '),
      words: group.map((w) => ({ start: +(w.start - start).toFixed(3), end: +(w.end - start).toFixed(3), word: w.word })),
      highlights: group
        .map((w) => w.word)
        .filter((w) => hl.has(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))),
    });
  }
  // Fallback when the transcript has no word timings: one cue per segment.
  if (!cues.length) {
    for (const s of segments.filter((x) => x.end > start && x.start < end)) {
      cues.push({ start: Math.max(0, s.start - start), end: Math.min(end, s.end) - start, text: s.text, highlights: [] });
    }
  }
  return cues;
}

const pad = (n, w = 2) => String(Math.floor(n)).padStart(w, '0');
export function srtTime(sec) {
  const ms = Math.round((sec % 1) * 1000);
  return `${pad(sec / 3600)}:${pad((sec % 3600) / 60)}:${pad(sec % 60)},${pad(ms, 3)}`;
}

export function toSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
}

export function transcriptForPrompt(segments) {
  return segments.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`).join('\n');
}
