import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env.js';
import { one, query } from '../db/pool.js';
import { validate } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/auth.js';
import { createSession, destroyAllSessions, destroySession } from '../services/sessions.js';
import { getSubscription } from '../services/billing.js';
import { sendEmail, templates } from '../services/email/index.js';
import { ah, badRequest, conflict, unauthorized } from '../utils/errors.js';
import { randomToken, sha256 } from '../utils/crypto.js';

const r = Router();
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 12);

const password = z.string().min(8, 'Password must be at least 8 characters').max(200)
  .regex(/[A-Za-z]/, 'Password must contain a letter').regex(/\d/, 'Password must contain a number');
const email = z.string().trim().toLowerCase().email().max(254);

export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, avatarUrl: u.avatar_url, emailVerified: u.email_verified });

r.post('/register', authLimiter, validate({ body: z.object({ email, password, name: z.string().trim().min(1).max(100) }) }), ah(async (req, res) => {
  const { email: e, password: p, name } = req.body;
  if (await one('SELECT 1 FROM users WHERE email=$1', [e])) throw conflict('An account with this email already exists.');
  const hash = await bcrypt.hash(p, 12);
  const user = await one(`INSERT INTO users (email, password_hash, name) VALUES ($1,$2,$3) RETURNING *`, [e, hash, name]);
  await getSubscription(user.id); // attaches the free plan
  await createSession(res, user.id, req);
  sendEmail({ to: e, ...templates.welcome(name) }).catch(() => {});
  res.status(201).json({ user: publicUser(user) });
}));

r.post('/login', authLimiter, validate({ body: z.object({ email, password: z.string().min(1).max(200) }) }), ah(async (req, res) => {
  const user = await one('SELECT * FROM users WHERE email=$1', [req.body.email]);
  // Constant-ish time: always run bcrypt even when the user does not exist.
  const ok = await bcrypt.compare(req.body.password, user?.password_hash || DUMMY_HASH);
  if (!user || !user.password_hash || !ok) throw unauthorized('Incorrect email or password.');
  await createSession(res, user.id, req);
  res.json({ user: publicUser(user) });
}));

r.post('/logout', ah(async (req, res) => {
  await destroySession(res, req.sessionToken);
  res.json({ ok: true });
}));

r.get('/me', ah(async (req, res) => {
  if (!req.user) return res.json({ user: null });
  res.json({ user: publicUser(req.user) });
}));

r.post('/forgot-password', authLimiter, validate({ body: z.object({ email }) }), ah(async (req, res) => {
  const user = await one('SELECT id, email FROM users WHERE email=$1', [req.body.email]);
  if (user) {
    const token = randomToken(32);
    await query(`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '1 hour')`, [user.id, sha256(token)]);
    await sendEmail({ to: user.email, ...templates.passwordReset(`${env.appUrl}/reset-password?token=${token}`) });
  }
  // Same response either way: do not reveal which emails are registered.
  res.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent.' });
}));

r.post('/reset-password', authLimiter, validate({ body: z.object({ token: z.string().min(10).max(200), password }) }), ah(async (req, res) => {
  const row = await one(
    `SELECT * FROM password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()`,
    [sha256(req.body.token)],
  );
  if (!row) throw badRequest('This reset link is invalid or has expired.');
  const hash = await bcrypt.hash(req.body.password, 12);
  await query('UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1', [row.user_id, hash]);
  await query('UPDATE password_resets SET used_at=now() WHERE id=$1', [row.id]);
  await destroyAllSessions(row.user_id);
  await createSession(res, row.user_id, req);
  res.json({ ok: true });
}));

r.post('/change-password', requireAuth, validate({ body: z.object({ currentPassword: z.string().max(200).optional(), newPassword: password }) }), ah(async (req, res) => {
  const user = await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (user.password_hash && !(await bcrypt.compare(req.body.currentPassword || '', user.password_hash)))
    throw badRequest('Current password is incorrect.');
  await query('UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1', [req.user.id, await bcrypt.hash(req.body.newPassword, 12)]);
  await destroyAllSessions(req.user.id);
  await createSession(res, req.user.id, req);
  res.json({ ok: true });
}));

// ───────────── Google sign-in (OAuth 2.0 authorization code flow) ─────────────
r.get('/google', ah(async (_req, res) => {
  if (!env.google.clientId) return res.redirect(`${env.appUrl}/login?error=google_not_configured`);
  const state = randomToken(24);
  await query(`INSERT INTO oauth_states (state, purpose, expires_at) VALUES ($1,'google_login', now() + interval '10 minutes')`, [state]);
  const p = new URLSearchParams({
    client_id: env.google.clientId, redirect_uri: `${env.apiUrl}/api/auth/google/callback`, response_type: 'code',
    scope: 'openid email profile', state, prompt: 'select_account',
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${p}`);
}));

r.get('/google/callback', ah(async (req, res) => {
  const fail = (code) => res.redirect(`${env.appUrl}/login?error=${code}`);
  const { code, state } = req.query;
  if (!code || !state) return fail('google_cancelled');
  const st = await one(`DELETE FROM oauth_states WHERE state=$1 AND purpose='google_login' AND expires_at > now() RETURNING *`, [String(state)]);
  if (!st) return fail('google_state');
  const tr = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(code), client_id: env.google.clientId, client_secret: env.google.clientSecret,
      redirect_uri: `${env.apiUrl}/api/auth/google/callback`, grant_type: 'authorization_code',
    }),
  });
  const tok = await tr.json();
  if (!tr.ok) return fail('google_token');
  const ui = await (await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tok.access_token}` } })).json();
  if (!ui.email || !ui.email_verified) return fail('google_email_unverified');
  let user = await one('SELECT * FROM users WHERE google_id=$1 OR email=$2 ORDER BY (google_id=$1) DESC LIMIT 1', [ui.sub, ui.email.toLowerCase()]);
  if (!user) {
    user = await one(
      `INSERT INTO users (email, name, avatar_url, google_id, email_verified) VALUES ($1,$2,$3,$4,true) RETURNING *`,
      [ui.email.toLowerCase(), ui.name || '', ui.picture || null, ui.sub],
    );
    await getSubscription(user.id);
  } else if (!user.google_id) {
    await query('UPDATE users SET google_id=$2, email_verified=true, avatar_url=COALESCE(avatar_url,$3) WHERE id=$1', [user.id, ui.sub, ui.picture || null]);
  }
  await createSession(res, user.id, req);
  res.redirect(`${env.appUrl}/app`);
}));

r.get('/providers', (_req, res) => res.json({ google: !!env.google.clientId }));

export default r;
