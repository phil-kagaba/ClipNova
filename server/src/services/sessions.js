import { env } from '../config/env.js';
import { one, query } from '../db/pool.js';
import { randomToken, sha256 } from '../utils/crypto.js';

export const SESSION_COOKIE = 'cn_session';
const SESSION_DAYS = 30;

export const cookieOptions = () => ({
  httpOnly: true,
  secure: env.isProd,
  sameSite: 'lax',
  path: '/',
  maxAge: SESSION_DAYS * 24 * 3600 * 1000,
});

export async function createSession(res, userId, req) {
  const token = randomToken(32);
  await query(
    `INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at)
     VALUES ($1,$2,$3,$4, now() + ($5 || ' days')::interval)`,
    [userId, sha256(token), (req.get('user-agent') || '').slice(0, 300), req.ip, String(SESSION_DAYS)],
  );
  res.cookie(SESSION_COOKIE, token, cookieOptions());
}

export async function getSessionUser(token) {
  if (!token) return null;
  return one(
    `UPDATE sessions s SET last_seen_at = now()
       FROM users u
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.id = s.user_id
      RETURNING u.id, u.email, u.name, u.role, u.avatar_url, u.email_verified, s.id AS session_id`,
    [sha256(token)],
  );
}

export async function destroySession(res, token) {
  if (token) await query('DELETE FROM sessions WHERE token_hash=$1', [sha256(token)]);
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
}

export const destroyAllSessions = (userId) => query('DELETE FROM sessions WHERE user_id=$1', [userId]);
