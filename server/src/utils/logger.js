import pino from 'pino';
import { env } from '../config/env.js';

let transport;
if (!env.isProd) {
  try {
    await import('pino-pretty');
    transport = { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } };
  } catch {
    /* pino-pretty not installed (production image) */
  }
}

export const logger = pino({
  level: process.env.LOG_LEVEL || (env.isProd ? 'info' : 'debug'),
  transport,
  redact: ['req.headers.cookie', 'req.headers.authorization', '*.password', '*.token'],
});
