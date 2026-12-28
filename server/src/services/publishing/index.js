/**
 * Social publishing — official APIs only. Nothing here pretends to post where it cannot.
 *
 *   youtube    -> YouTube Data API v3 (OAuth 2.0, scope youtube.upload). Vertical videos ≤ 3 min are
 *                 classified as Shorts by YouTube. Scheduling uses YouTube's native `status.publishAt`.
 *   tiktok     -> MANUAL. TikTok's Content Posting API requires an audited developer app; add an adapter
 *                 here once approved.
 *   instagram, facebook -> MANUAL. Meta Graph API Reels publishing requires a Business/Creator account linked
 *                 to a Facebook Page and Meta app review.
 *   linkedin   -> MANUAL. LinkedIn video posting requires Community Management API access.
 *   x          -> MANUAL. X API media upload requires a paid API tier.
 * Manual platforms get a download link + copy-ready caption and the publication is tracked as `manual_pending`
 * until the user marks it posted.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { env } from '../../config/env.js';
import { one, query } from '../../db/pool.js';
import { decrypt, encrypt } from '../../utils/crypto.js';

export const PLATFORM_INFO = {
  youtube: { name: 'YouTube Shorts', mode: () => (env.youtube.clientId ? 'api' : 'manual'), note: 'Direct upload via YouTube Data API.', uploadUrl: 'https://studio.youtube.com' },
  tiktok: { name: 'TikTok', mode: () => 'manual', note: 'Requires an audited TikTok Content Posting API app. Download and upload manually.', uploadUrl: 'https://www.tiktok.com/upload' },
  instagram: { name: 'Instagram Reels', mode: () => 'manual', note: 'Meta Graph API requires a Business account and app review. Download and upload manually.', uploadUrl: 'https://www.instagram.com' },
  facebook: { name: 'Facebook Reels', mode: () => 'manual', note: 'Meta Graph API requires app review. Download and upload manually.', uploadUrl: 'https://www.facebook.com/reels/create' },
  linkedin: { name: 'LinkedIn', mode: () => 'manual', note: 'Requires LinkedIn Community Management API access. Download and upload manually.', uploadUrl: 'https://www.linkedin.com/feed/' },
  x: { name: 'X', mode: () => 'manual', note: 'Requires a paid X API tier. Download and upload manually.', uploadUrl: 'https://x.com/compose/post' },
};

export function platformList() {
  return Object.entries(PLATFORM_INFO).map(([id, p]) => ({ id, name: p.name, mode: p.mode(), note: p.note, uploadUrl: p.uploadUrl }));
}

// ───────────── YouTube OAuth ─────────────
const YT_SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];
const ytRedirect = () => `${env.apiUrl}/api/social/youtube/callback`;

export function youtubeAuthUrl(state) {
  const p = new URLSearchParams({
    client_id: env.youtube.clientId, redirect_uri: ytRedirect(), response_type: 'code',
    scope: YT_SCOPES.join(' '), access_type: 'offline', prompt: 'consent', state, include_granted_scopes: 'true',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenRequest(body) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.youtube.clientId, client_secret: env.youtube.clientSecret, ...body }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Google token error: ${j.error_description || j.error}`);
  return j;
}

export async function connectYoutube(userId, code) {
  const tok = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: ytRedirect() });
  const r = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { authorization: `Bearer ${tok.access_token}` },
  });
  const ch = (await r.json()).items?.[0];
  if (!ch) throw new Error('No YouTube channel found on this Google account.');
  await query(
    `INSERT INTO social_accounts (user_id, platform, external_id, display_name, access_token_enc, refresh_token_enc, token_expires_at, scopes)
     VALUES ($1,'youtube',$2,$3,$4,$5, now() + ($6 || ' seconds')::interval, $7)
     ON CONFLICT (user_id, platform, external_id) DO UPDATE SET display_name=EXCLUDED.display_name,
       access_token_enc=EXCLUDED.access_token_enc,
       refresh_token_enc=COALESCE(EXCLUDED.refresh_token_enc, social_accounts.refresh_token_enc),
       token_expires_at=EXCLUDED.token_expires_at, scopes=EXCLUDED.scopes`,
    [userId, ch.id, ch.snippet.title, encrypt(tok.access_token), tok.refresh_token ? encrypt(tok.refresh_token) : null, String(tok.expires_in || 3600), tok.scope],
  );
}

async function youtubeAccessToken(account) {
  if (new Date(account.token_expires_at) > new Date(Date.now() + 60_000)) return decrypt(account.access_token_enc);
  const refresh = decrypt(account.refresh_token_enc);
  if (!refresh) throw new Error('YouTube connection expired. Reconnect your account.');
  const tok = await tokenRequest({ refresh_token: refresh, grant_type: 'refresh_token' });
  await query(`UPDATE social_accounts SET access_token_enc=$2, token_expires_at=now() + ($3 || ' seconds')::interval WHERE id=$1`, [
    account.id, encrypt(tok.access_token), String(tok.expires_in || 3600),
  ]);
  return tok.access_token;
}

/** Resumable upload to YouTube. Returns { id, url }. */
export async function uploadToYoutube({ accountId, filePath, title, description, tags, privacy, publishAt }) {
  const account = await one('SELECT * FROM social_accounts WHERE id=$1', [accountId]);
  if (!account) throw new Error('Social account not found.');
  const token = await youtubeAccessToken(account);
  const { size } = await fsp.stat(filePath);
  const status = { privacyStatus: publishAt ? 'private' : privacy || 'private', selfDeclaredMadeForKids: false };
  if (publishAt) status.publishAt = new Date(publishAt).toISOString();
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8',
      'x-upload-content-length': String(size), 'x-upload-content-type': 'video/mp4',
    },
    body: JSON.stringify({
      snippet: { title: String(title).slice(0, 100), description: String(description || '').slice(0, 4900), tags: (tags || []).slice(0, 15), categoryId: '22' },
      status,
    }),
  });
  if (!init.ok) throw new Error(`YouTube rejected the upload: ${(await init.text()).slice(0, 300)}`);
  const location = init.headers.get('location');
  const put = await fetch(location, {
    method: 'PUT',
    headers: { 'content-type': 'video/mp4', 'content-length': String(size) },
    body: fs.createReadStream(filePath),
    duplex: 'half',
  });
  const j = await put.json();
  if (!put.ok) throw new Error(`YouTube upload failed: ${j.error?.message || put.status}`);
  return { id: j.id, url: `https://youtube.com/shorts/${j.id}` };
}
