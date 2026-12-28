/* Client copy of server/src/services/analysis/boundaries.js#buildCaptionCues, used to rebuild captions live after trimming. */
const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function buildCaptionCues(segments, start, end, { maxWords = 4, highlight = [] } = {}) {
  const hl = new Set(highlight.map(norm));
  const words = segments.flatMap((s) => s.words || []).filter((w) => w.start >= start - 0.05 && w.end <= end + 0.05);
  const cues = [];
  for (let i = 0; i < words.length; i += maxWords) {
    const g = words.slice(i, i + maxWords);
    cues.push({
      start: +Math.max(0, g[0].start - start).toFixed(3),
      end: +(g[g.length - 1].end - start).toFixed(3),
      text: g.map((w) => w.word).join(' '),
      words: g.map((w) => ({ start: +(w.start - start).toFixed(3), end: +(w.end - start).toFixed(3), word: w.word })),
      highlights: g.map((w) => w.word).filter((w) => hl.has(norm(w))),
    });
  }
  if (!cues.length) {
    for (const s of segments.filter((x) => x.end > start && x.start < end)) {
      cues.push({ start: Math.max(0, s.start - start), end: Math.min(end, s.end) - start, text: s.text, highlights: [] });
    }
  }
  return cues;
}

export const isHighlighted = (word, highlights = []) => highlights.map(norm).includes(norm(word));
