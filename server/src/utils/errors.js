export class HttpError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code || httpCode(status);
    this.details = details;
  }
}

function httpCode(status) {
  return (
    {
      400: 'bad_request',
      401: 'unauthorized',
      402: 'payment_required',
      403: 'forbidden',
      404: 'not_found',
      409: 'conflict',
      413: 'payload_too_large',
      422: 'unprocessable',
      429: 'rate_limited',
      501: 'not_implemented',
    }[status] || 'error'
  );
}

export const badRequest = (m, d) => new HttpError(400, m, 'bad_request', d);
export const unauthorized = (m = 'Authentication required') => new HttpError(401, m);
export const forbidden = (m = 'You do not have access to this resource') => new HttpError(403, m);
export const notFound = (m = 'Not found') => new HttpError(404, m);
export const conflict = (m) => new HttpError(409, m);
export const quotaExceeded = (m) => new HttpError(402, m, 'quota_exceeded');

/** Wrap async route handlers so rejections reach the error middleware. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
