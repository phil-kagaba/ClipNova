import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { many, one, query } from '../db/pool.js';
import { validate } from '../middleware/validate.js';
import { ah, badRequest } from '../utils/errors.js';
import { publicUser } from './auth.js';
import { destroySession } from '../services/sessions.js';
import { removeObjects } from '../services/storage/index.js';

const r = Router();

r.get('/', ah(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  const sessions = await many(
    `SELECT id, user_agent, ip, created_at, last_seen_at, id = $2 AS current FROM sessions WHERE user_id=$1 AND expires_at > now() ORDER BY last_seen_at DESC`,
    [req.user.id, req.user.session_id],
  );
  res.json({ user: { ...publicUser(u), preferences: u.preferences, hasPassword: !!u.password_hash, googleLinked: !!u.google_id }, sessions });
}));

const brand = z.object({
  watermarkText: z.string().max(40).optional(),
  watermarkPosition: z.enum(['top-right', 'top-left', 'bottom-right', 'bottom-left']).optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  captionTemplate: z.string().max(30).optional(),
  introText: z.string().max(80).optional(),
  outroText: z.string().max(80).optional(),
}).partial();

r.patch('/', validate({
  body: z.object({
    name: z.string().trim().min(1).max(100).optional(),
    preferences: z.object({ brandKit: brand.optional(), emailNotifications: z.boolean().optional(), defaultClipDuration: z.number().int().min(15).max(180).optional() }).partial().optional(),
  }),
}), ah(async (req, res) => {
  const { name, preferences } = req.body;
  const u = await one(
    `UPDATE users SET name=COALESCE($2,name), preferences = preferences || COALESCE($3::jsonb,'{}'::jsonb), updated_at=now() WHERE id=$1 RETURNING *`,
    [req.user.id, name ?? null, preferences ? JSON.stringify(preferences) : null],
  );
  res.json({ user: { ...publicUser(u), preferences: u.preferences } });
}));

r.delete('/sessions/:id', validate({ params: z.object({ id: z.string().uuid() }) }), ah(async (req, res) => {
  await query('DELETE FROM sessions WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

/** Permanently deletes the account and all of its files. Requires password (if set) and typed confirmation. */
r.delete('/', validate({ body: z.object({ password: z.string().max(200).optional(), confirm: z.literal('DELETE') }) }), ah(async (req, res) => {
  const u = await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (u.password_hash && !(await bcrypt.compare(req.body.password || '', u.password_hash))) throw badRequest('Password is incorrect.');
  const keys = (await many('SELECT key FROM storage_objects WHERE user_id=$1', [req.user.id])).map((k) => k.key);
  await removeObjects(keys);
  await query('DELETE FROM users WHERE id=$1', [req.user.id]);
  await destroySession(res, null);
  res.json({ ok: true });
}));

export default r;
