/**
 * Serves files for the LOCAL storage driver only, via expiring HMAC-signed URLs.
 * Supports HTTP Range requests so the browser can seek in videos. With S3 storage, clients
 * receive presigned S3 URLs instead and this route is unused.
 */
import { Router } from 'express';
import fs from 'node:fs';
import { localStorage } from '../services/storage/index.js';

const r = Router();

r.get('/*', (req, res) => {
  const key = req.params[0];
  const { exp, sig, dl } = req.query;
  let file;
  try {
    if (!localStorage.verify(key, exp, sig, dl)) return res.status(403).json({ error: { code: 'forbidden', message: 'Link expired or invalid.' } });
    file = localStorage.resolve(key);
  } catch {
    return res.status(400).end();
  }
  if (!fs.existsSync(file)) return res.status(404).end();
  res.setHeader('cache-control', 'private, max-age=3600');
  res.setHeader('cross-origin-resource-policy', 'cross-origin');
  if (dl) res.attachment(String(dl));
  res.sendFile(file, { acceptRanges: true, dotfiles: 'deny' });
});

export default r;
