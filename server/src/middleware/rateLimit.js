import rateLimit from 'express-rate-limit';

const json = (message) => ({ error: { code: 'rate_limited', message } });

export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Too many requests, slow down.'),
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Too many authentication attempts. Try again in 15 minutes.'),
});

/** Per-user limiter for expensive operations (imports, renders). */
export const heavyLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 60,
  keyGenerator: (req) => req.user?.id || req.ip,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Hourly processing request limit reached.'),
});
