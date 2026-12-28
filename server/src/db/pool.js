import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

// Return NUMERIC as JS numbers (durations, timestamps) instead of strings.
pg.types.setTypeParser(1700, (v) => (v == null ? null : parseFloat(v)));
// BIGINT counts -> number (safe for byte sizes we deal with)
pg.types.setTypeParser(20, (v) => (v == null ? null : parseInt(v, 10)));

export const pool = new pg.Pool({ connectionString: env.databaseUrl, max: 10 });
pool.on('error', (err) => logger.error({ err }, 'postgres pool error'));

export const query = (text, params) => pool.query(text, params);
export const one = async (text, params) => (await pool.query(text, params)).rows[0] || null;
export const many = async (text, params) => (await pool.query(text, params)).rows;

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
