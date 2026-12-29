import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { Config } from '../config.js';

const logger = new Logger('PostgreSQL');

export function createPostgres(config: Config): pg.Pool {
  const pool = new pg.Pool({
    host: config.POSTGRES_HOST,
    port: config.POSTGRES_PORT,
    user: config.POSTGRES_USER,
    password: config.POSTGRES_PASSWORD,
    database: config.POSTGRES_DB,
    connectionTimeoutMillis: 2000,
  });
  // Without this listener, losing an idle connection would stop the whole process.
  pool.on('error', (error) => logger.warn(`PostgreSQL connection lost: ${error.message}`));
  return pool;
}
