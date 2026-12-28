import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCaptionCues, overlaps, snapToSegments, srtTime, toSrt } from '../src/services/analysis/boundaries.js';

const segs = [
  { start: 0, end: 4, text: 'One two three four.', words: [{ start: 0, end: 1, word: 'One' }, { start: 1, end: 2, word: 'two' }, { start: 2, end: 3, word: 'three' }, { start: 3, end: 4, word: 'four.' }] },
  { start: 5, end: 9, text: 'Five six seven eight.', words: [{ start: 5, end: 6, word: 'Five' }, { start: 6, end: 7, word: 'six' }, { start: 7, end: 8, word: 'seven' }, { start: 8, end: 9, word: 'eight.' }] },
  { start: 10, end: 14, text: 'Nine ten eleven twelve.', words: [] },
];

test('snapToSegments expands to sentence boundaries', () => {
  const r = snapToSegments(segs, 1.5, 6, { min: 1, max: 30 });
  assert.equal(r.start, 0); // clamped at 0 after padding
  assert.equal(r.end, 9.25);
});

test('snapToSegments trims clips that exceed max', () => {
  const r = snapToSegments(segs, 0, 14, { min: 1, max: 9 });
  assert.ok(r.end <= 9.25 + 1e-9, `end ${r.end}`);
});

test('snapToSegments extends clips shorter than min', () => {
  const r = snapToSegments(segs, 0, 3, { min: 8, max: 30 });
  assert.equal(r.end, 9.25);
});

test('overlaps detects meaningful overlap only', () => {
  assert.equal(overlaps({ start: 0, end: 10 }, { start: 5, end: 15 }), true);
  assert.equal(overlaps({ start: 0, end: 10 }, { start: 9.9, end: 20 }), false);
});

test('buildCaptionCues groups words relative to clip start and marks highlights', () => {
  const cues = buildCaptionCues(segs, 5, 9, { maxWords: 2, highlight: ['seven'] });
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], {
    start: 0, end: 2, text: 'Five six', highlights: [],
    words: [{ start: 0, end: 1, word: 'Five' }, { start: 1, end: 2, word: 'six' }],
  });
  assert.deepEqual(cues[1].highlights, ['seven']);
});

test('buildCaptionCues falls back to segments without word timings', () => {
  const cues = buildCaptionCues(segs, 10, 14);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].text, 'Nine ten eleven twelve.');
});

test('SRT formatting', () => {
  assert.equal(srtTime(3661.5), '01:01:01,500');
  assert.equal(toSrt([{ start: 0, end: 1.25, text: 'Hi' }]), '1\n00:00:00,000 --> 00:00:01,250\nHi\n');
});
