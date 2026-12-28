import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assColor, buildAss, mergeEdits } from '../src/services/video/captions.js';
import { outputSize, videoFilter } from '../src/services/video/render.js';

test('assColor converts #RRGGBB to ASS &HAABBGGRR', () => {
  assert.equal(assColor('#FF8000'), '&H000080FF');
});

test('outputSize respects aspect and short-side resolution', () => {
  assert.deepEqual(outputSize('9:16', 1080), { width: 1080, height: 1920 });
  assert.deepEqual(outputSize('16:9', 720), { width: 1280, height: 720 });
  assert.deepEqual(outputSize('1:1', 720), { width: 720, height: 720 });
});

test('buildAss emits captions, highlights, watermark and escapes braces', () => {
  const edits = mergeEdits({ captions: { template: 'bold' }, branding: { watermarkText: 'MyBrand' } });
  const ass = buildAss({
    width: 1080, height: 1920, duration: 10, edits,
    cues: [{ start: 0, end: 1.5, text: 'hello {world} money', highlights: ['money'] }],
  });
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /Dialogue: 0,0:00:00\.00,0:00:01\.50,Caption/);
  assert.match(ass, /HELLO \(WORLD\)/); // uppercase template, braces neutralised
  assert.match(ass, /\{\\c&H[0-9A-F]+&?\}MONEY/);
  assert.match(ass, /MyBrand/);
});

test('captions can be disabled while watermark remains', () => {
  const ass = buildAss({ width: 720, height: 1280, duration: 5, edits: mergeEdits({ captions: { enabled: false } }), cues: [{ start: 0, end: 1, text: 'x' }], watermark: 'ClipNova' });
  assert.doesNotMatch(ass, /,Caption,/);
  assert.match(ass, /ClipNova/);
});

test('videoFilter builds crop/scale chain with subtitles', () => {
  const f = videoFilter({ edits: mergeEdits({ crop: { x: 0.3, zoom: 1.2 } }), width: 1080, height: 1920, duration: 30, assFile: 'a.ass' });
  assert.match(f, /^crop=/);
  assert.match(f, /\*0\.3/);
  assert.match(f, /scale=1080:1920/);
  assert.match(f, /subtitles=a\.ass/);
  assert.match(f, /fade=t=out:st=29\.70/);
});
