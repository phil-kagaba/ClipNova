import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '../..');

const str = (k, d = '') => (process.env[k] ?? d).toString().trim();
const int = (k, d) => {
  const v = parseInt(process.env[k] ?? '', 10);
  return Number.isFinite(v) ? v : d;
};
const bool = (k, d = false) => {
  const v = process.env[k];
  return v == null || v === '' ? d : ['1', 'true', 'yes'].includes(v.toLowerCase());
};

export const env = {
  nodeEnv: str('NODE_ENV', 'development'),
  isProd: str('NODE_ENV') === 'production',
  appName: str('APP_NAME', 'ClipNova'),
  port: int('PORT', 4000),
  appUrl: str('APP_URL', 'http://localhost:5173'),
  apiUrl: str('API_URL', 'http://localhost:4000'),
  corsOrigins: str('CORS_ORIGINS', 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),

  sessionSecret: str('SESSION_SECRET', 'dev-session-secret'),
  fileSigningSecret: str('FILE_SIGNING_SECRET', 'dev-file-secret'),
  tokenEncryptionKey: str('TOKEN_ENCRYPTION_KEY', '0'.repeat(64)),

  databaseUrl: str('DATABASE_URL', 'postgres://clipnova:clipnova@localhost:5432/clipnova'),
  redisUrl: str('REDIS_URL', 'redis://localhost:6379'),
  workerConcurrency: int('WORKER_CONCURRENCY', 2),

  ffmpegPath: str('FFMPEG_PATH'),
  ffprobePath: str('FFPROBE_PATH'),

  storage: {
    driver: str('STORAGE_DRIVER', 'local'),
    localDir: path.resolve(SERVER_ROOT, str('LOCAL_STORAGE_DIR', './storage')),
    s3: {
      bucket: str('S3_BUCKET'),
      region: str('S3_REGION', 'us-east-1'),
      endpoint: str('S3_ENDPOINT') || undefined,
      accessKeyId: str('S3_ACCESS_KEY_ID'),
      secretAccessKey: str('S3_SECRET_ACCESS_KEY'),
      forcePathStyle: bool('S3_FORCE_PATH_STYLE'),
    },
  },
  maxUploadMb: int('MAX_UPLOAD_MB', 2048),

  ingest: {
    driver: str('INGEST_DRIVER', 'mock'),
    providerUrl: str('INGEST_PROVIDER_URL'),
    providerKey: str('INGEST_PROVIDER_KEY'),
    youtubeApiKey: str('YOUTUBE_API_KEY'),
  },

  ai: {
    transcriptionDriver: str('TRANSCRIPTION_DRIVER', 'mock'),
    openaiKey: str('OPENAI_API_KEY'),
    transcriptionModel: str('TRANSCRIPTION_MODEL', 'whisper-1'),
    analysisDriver: str('ANALYSIS_DRIVER', 'mock'),
    anthropicKey: str('ANTHROPIC_API_KEY'),
    anthropicModel: str('ANTHROPIC_MODEL', 'claude-opus-5-5'),
  },

  google: { clientId: str('GOOGLE_CLIENT_ID'), clientSecret: str('GOOGLE_CLIENT_SECRET') },

  email: {
    driver: str('EMAIL_DRIVER', 'console'),
    host: str('SMTP_HOST'),
    port: int('SMTP_PORT', 587),
    user: str('SMTP_USER'),
    pass: str('SMTP_PASS'),
    from: str('EMAIL_FROM', 'ClipNova <no-reply@example.com>'),
  },

  payments: {
    provider: str('PAYMENT_PROVIDER', 'manual'),
    stripeSecret: str('STRIPE_SECRET_KEY'),
    stripeWebhookSecret: str('STRIPE_WEBHOOK_SECRET'),
    manualInstructions: str('MANUAL_PAYMENT_INSTRUCTIONS', 'Contact support to pay manually.'),
  },

  youtube: { clientId: str('YOUTUBE_CLIENT_ID'), clientSecret: str('YOUTUBE_CLIENT_SECRET') },
};

export function assertProductionSecrets() {
  if (!env.isProd) return;
  const weak = [];
  if (env.sessionSecret.startsWith('dev') || env.sessionSecret.startsWith('change-me')) weak.push('SESSION_SECRET');
  if (env.fileSigningSecret.startsWith('dev') || env.fileSigningSecret.startsWith('change-me')) weak.push('FILE_SIGNING_SECRET');
  if (/^0+$/.test(env.tokenEncryptionKey)) weak.push('TOKEN_ENCRYPTION_KEY');
  if (weak.length) throw new Error(`Refusing to start in production with default secrets: ${weak.join(', ')}`);
}
