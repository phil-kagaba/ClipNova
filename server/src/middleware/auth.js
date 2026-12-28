import { getSessionUser, SESSION_COOKIE } from '../services/sessions.js';
import { forbidden, unauthorized } from '../utils/errors.js';

/** Attaches req.user when a valid session cookie is present. Never throws. */
export async function loadUser(req, _res, next) {
  try {
    req.sessionToken = req.cookies?.[SESSION_COOKIE];
    req.user = await getSessionUser(req.sessionToken);
  } catch (e) {
    return next(e);
  }
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== 'admin') return next(forbidden('Admin access required'));
  next();
}

/**
 * CSRF defence for cookie-authenticated, state-changing requests:
 * browsers always send Origin on cross-site POST/PUT/PATCH/DELETE; reject unknown origins.
 */
export function originCheck(allowed) {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.path.startsWith('/api/billing/webhook')) return next(); // signed by Stripe
    const origin = req.get('origin');
    if (!origin || allowed.includes(origin)) return next();
    return next(forbidden('Cross-origin request blocked'));
  };
}
