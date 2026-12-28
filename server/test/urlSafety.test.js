import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertPublicHost, detectSource, isPrivateIp, parsePublicUrl } from '../src/services/urlSafety.js';

test('private / reserved IPs are blocked', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '142.250.72.14', '2606:4700:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
});

test('parsePublicUrl rejects dangerous URLs', () => {
  for (const u of ['file:///etc/passwd', 'http://localhost/x.mp4', 'http://127.0.0.1/a.mp4', 'http://user:pw@example.com/a.mp4',
    'http://example.com:8080/a.mp4', 'gopher://x', 'http://metadata.google.internal/', 'http://[::1]/a.mp4', 'not a url']) {
    assert.throws(() => parsePublicUrl(u), undefined, u);
  }
  assert.ok(parsePublicUrl('https://example.com/video.mp4'));
});

test('assertPublicHost rejects hostnames resolving to private IPs (DNS rebinding style)', async () => {
  const fakeLookup = async () => [{ address: '10.0.0.5' }];
  await assert.rejects(assertPublicHost(new URL('https://evil.example.com'), fakeLookup));
  const okLookup = async () => [{ address: '93.184.216.34' }];
  await assertPublicHost(new URL('https://example.com'), okLookup);
});

test('detectSource recognises YouTube variants', () => {
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://youtube.com/shorts/dQw4w9WgXcQ', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10']) {
    const s = detectSource(u);
    assert.equal(s.platform, 'youtube');
    assert.equal(s.id, 'dQw4w9WgXcQ');
  }
  assert.throws(() => detectSource('https://www.youtube.com/watch?v=bad'));
});

test('detectSource handles direct links, vimeo and rejects unsupported pages', () => {
  assert.equal(detectSource('https://cdn.example.com/talk.mp4').platform, 'direct');
  assert.equal(detectSource('https://vimeo.com/123456').id, '123456');
  assert.throws(() => detectSource('https://example.com/blog/post'));
});
