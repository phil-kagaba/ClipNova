/**
 * URL validation & SSRF protection.
 * - only http(s), default ports
 * - no credentials in URL
 * - hostname must resolve exclusively to public unicast addresses (blocks localhost,
 *   RFC1918, link-local / cloud metadata 169.254.169.254, CGNAT, multicast, IPv6 ULA ...)
 * - redirects are followed manually and every hop is re-validated
 */
import dns from 'node:dns/promises';
import net from 'node:net';

const PRIVATE_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

const v4ToInt = (ip) => ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (v4ToInt(base) & mask);
    });
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(lower.replace(/^0+/, ''));
  }
  return true; // unknown format -> treat as unsafe
}

export function parsePublicUrl(raw) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    throw new Error('That does not look like a valid URL.');
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http(s) links are supported.');
  if (u.username || u.password) throw new Error('URLs with embedded credentials are not allowed.');
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('Non-standard ports are not allowed.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local'))
    throw new Error('Internal hosts are not allowed.');
  if (net.isIP(host) && isPrivateIp(host)) throw new Error('Private network addresses are not allowed.');
  return u;
}

export async function assertPublicHost(u, lookup = dns.lookup) {
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address)))
    throw new Error('That URL resolves to a private or reserved network address.');
}

/** fetch() that re-validates every redirect hop. */
export async function safeFetch(rawUrl, init = {}, maxRedirects = 5) {
  let url = parsePublicUrl(rawUrl);
  for (let i = 0; i <= maxRedirects; i++) {
    await assertPublicHost(url);
    const res = await fetch(url, { ...init, redirect: 'manual', signal: init.signal || AbortSignal.timeout(30_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = parsePublicUrl(new URL(res.headers.get('location'), url).toString());
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects.');
}

// ───────────── Source detection ─────────────
const YT_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'music.youtube.com'];

export function youtubeId(u) {
  if (!YT_HOSTS.includes(u.hostname)) return null;
  if (u.hostname === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
  if (u.pathname === '/watch') return u.searchParams.get('v');
  const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([\w-]{6,})/);
  return m ? m[2] : null;
}

export function detectSource(raw) {
  const u = parsePublicUrl(raw);
  const yt = youtubeId(u);
  if (yt) {
    if (!/^[\w-]{11}$/.test(yt)) throw new Error('That YouTube link is missing a valid video id.');
    return { platform: 'youtube', id: yt, url: `https://www.youtube.com/watch?v=${yt}` };
  }
  if (/(^|\.)vimeo\.com$/.test(u.hostname)) {
    const id = u.pathname.split('/').filter(Boolean).find((s) => /^\d+$/.test(s));
    if (!id) throw new Error('That Vimeo link is missing a video id.');
    return { platform: 'vimeo', id, url: `https://vimeo.com/${id}` };
  }
  if (/\.(mp4|mov|m4v|webm|mkv)$/i.test(u.pathname)) return { platform: 'direct', id: null, url: u.toString() };
  throw new Error('Unsupported source. Paste a YouTube or Vimeo link, a direct link to a video file, or upload a file.');
}
