import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { loadUser, originCheck, requireAdmin, requireAuth } from './middleware/auth.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import projectRoutes from './routes/projects.js';
import clipRoutes from './routes/clips.js';
import socialRoutes from './routes/social.js';
import billingRoutes, { plansRouter, webhookRouter } from './routes/billing.js';
import adminRoutes from './routes/admin.js';
import fileRoutes from './routes/files.js';
import { dashboard, exportsRouter, folders, jobs } from './routes/misc.js';
import { pool } from './db/pool.js';
import { FFMPEG } from './services/video/ffmpeg.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url.startsWith('/api/files') || req.url === '/api/health' } }));

  // Must see the raw body; mounted before JSON parsing.
  app.use('/api/billing/webhook', webhookRouter);

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(originCheck(env.corsOrigins));
  app.use('/api/files', fileRoutes);
  app.use('/api', apiLimiter, loadUser);

  app.get('/api/health', async (_req, res) => {
    let db = 'ok';
    try {
      await pool.query('SELECT 1');
    } catch {
      db = 'down';
    }
    res.status(db === 'ok' ? 200 : 503).json({ status: db === 'ok' ? 'ok' : 'degraded', db });
  });

  // Public capability info so the UI can label mock integrations honestly.
  app.get('/api/config', (_req, res) => {
    res.json({
      appName: env.appName,
      ingest: env.ingest.driver,
      transcription: env.ai.transcriptionDriver === 'openai' && env.ai.openaiKey ? 'openai' : 'mock',
      analysis: env.ai.analysisDriver === 'anthropic' && env.ai.anthropicKey ? 'anthropic' : 'mock',
      payments: env.payments.provider,
      googleLogin: !!env.google.clientId,
      youtubePublishing: !!env.youtube.clientId,
      storage: env.storage.driver,
      maxUploadMb: env.maxUploadMb,
      ffmpeg: FFMPEG ? 'configured' : 'missing',
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/plans', plansRouter);
  app.use('/api/social', socialRoutes); // per-route auth (OAuth callback is public, state-bound)
  app.use('/api/me', requireAuth, userRoutes);
  app.use('/api/projects', requireAuth, projectRoutes);
  app.use('/api/clips', requireAuth, clipRoutes);
  app.use('/api/folders', requireAuth, folders);
  app.use('/api/exports', requireAuth, exportsRouter);
  app.use('/api/jobs', requireAuth, jobs);
  app.use('/api/dashboard', requireAuth, dashboard);
  app.use('/api/billing', billingRoutes);
  app.use('/api/admin', requireAdmin, adminRoutes);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}
