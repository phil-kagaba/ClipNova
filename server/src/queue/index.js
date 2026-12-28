import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env.js';
import { one, query } from '../db/pool.js';

export const QUEUE_NAME = 'clipnova';

let connection;
export function redis() {
  connection ||= new IORedis(env.redisUrl, { maxRetriesPerRequest: null, enableOfflineQueue: false, lazyConnect: false });
  return connection;
}

let queue;
export function getQueue() {
  queue ||= new Queue(QUEUE_NAME, {
    connection: redis(),
    defaultJobOptions: { attempts: 2, backoff: { type: 'exponential', delay: 15_000 }, removeOnComplete: 500, removeOnFail: 1000 },
  });
  return queue;
}

/**
 * Creates a tracking row in `jobs` and enqueues the BullMQ job (jobId = row id).
 * @param {'process_project'|'export_clip'|'publish'|'render_clip'} type
 */
export async function enqueue(type, { userId, projectId = null, refId = null, priority = 10, delay = 0, data = {} }) {
  const row = await one(
    `INSERT INTO jobs (user_id, project_id, type, ref_id) VALUES ($1,$2,$3,$4) RETURNING id`,
    [userId, projectId, type, refId],
  );
  await getQueue().add(type, { jobRowId: row.id, userId, projectId, refId, ...data }, { jobId: row.id, priority, delay });
  return row.id;
}

export async function updateJob(id, fields) {
  const sets = [];
  const vals = [id];
  for (const [k, v] of Object.entries(fields)) {
    vals.push(v);
    sets.push(`${k}=$${vals.length}`);
  }
  await query(`UPDATE jobs SET ${sets.join(', ')}, updated_at=now() WHERE id=$1`, vals);
}
