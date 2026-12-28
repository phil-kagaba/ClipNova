import test from 'node:test';
import assert from 'node:assert/strict';
import { canPreviewSource, proxyTimeoutMs } from '../src/services/video/render.js';

const meta = {
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac',
  hasAudio: true, width: 1908, height: 1080, bitRate: 2_247_000,
};

test('browser-ready MP4 is previewed directly', () => {
  assert.equal(canPreviewSource(meta, 'u/1/p/2/upload.mp4'), true);
  assert.equal(canPreviewSource({ ...meta, hasAudio: false, audioCodec: '' }, 'a.mp4'), true);
});

test('anything a browser may not play or stream well gets a proxy', () => {
  assert.equal(canPreviewSource(meta, 'a.mov'), false);
  assert.equal(canPreviewSource({ ...meta, formatName: 'matroska,webm' }, 'a.mp4'), false);
  assert.equal(canPreviewSource({ ...meta, videoCodec: 'hevc' }, 'a.mp4'), false);
  assert.equal(canPreviewSource({ ...meta, pixFmt: 'yuv420p10le' }, 'a.mp4'), false);
  assert.equal(canPreviewSource({ ...meta, audioCodec: 'ac3' }, 'a.mp4'), false);
  assert.equal(canPreviewSource({ ...meta, width: 3840, height: 2160 }, 'a.mp4'), false);
  assert.equal(canPreviewSource({ ...meta, bitRate: 20_000_000 }, 'a.mp4'), false);
  assert.equal(canPreviewSource({ ...meta, bitRate: 0 }, 'a.mp4'), false);
});

test('proxy time limit grows with the video but never drops below an hour', () => {
  assert.equal(proxyTimeoutMs(60), 3_600_000);
  assert.equal(proxyTimeoutMs(6204), 24_816_000);
  assert.equal(proxyTimeoutMs(undefined), 3_600_000);
});
