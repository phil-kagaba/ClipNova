import { assertProductionSecrets, env } from './config/env.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';
import { migrate } from './db/migrate.js';

assertProductionSecrets();

try {
  await migrate();
} catch (e) {
  logger.error(`Database not ready: ${e.message}. Is Postgres running? (npm run infra:up)`);
  process.exit(1);
}

// Optionally run the worker in the same process (handy for single-box deployments). Default: separate process.
if (process.env.RUN_WORKER_IN_API === 'true') {
  const { startWorker } = await import('./queue/worker.js');
  startWorker();
}

const app = createApp();
app.listen(env.port, () => logger.info(`${env.appName} API listening on ${env.apiUrl} (port ${env.port})`));
