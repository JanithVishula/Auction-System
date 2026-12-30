import { Redis } from 'ioredis';
import type { Config } from '../config.js';
import { applyMigrations } from '../database/migrations.js';
import { createPostgres } from '../infrastructure/postgres.js';

/** Gives tests an empty database and an empty Redis, never the ones used by `npm run dev`. */
export async function resetTestServices(config: Config): Promise<void> {
  const name = config.POSTGRES_DB;
  if (!/^[a-z_]+_test$/.test(name) || config.REDIS_DB === 0) {
    throw new Error(`Refusing to empty "${name}" and Redis ${config.REDIS_DB}: not for tests`);
  }

  const postgres = createPostgres({ ...config, POSTGRES_DB: 'postgres' });
  try {
    await postgres.query(`drop database if exists ${name} with (force)`);
    await postgres.query(`create database ${name}`);
  } finally {
    await postgres.end();
  }
  await applyMigrations(config);

  const redis = new Redis({
    host: config.REDIS_HOST,
    port: config.REDIS_PORT,
    db: config.REDIS_DB,
    maxRetriesPerRequest: 1,
  });
  redis.on('error', () => undefined); // flushdb below reports the problem.
  try {
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}
