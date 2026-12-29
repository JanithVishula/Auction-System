import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import pg from 'pg';
import { loadConfig, type Config } from '../config.js';
import { CONFIG, POSTGRES, REDIS } from './tokens.js';

const logger = new Logger('Infrastructure');

function createPostgres(config: Config): pg.Pool {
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

function createRedis(config: Config): Redis {
  const redis = new Redis({
    host: config.REDIS_HOST,
    port: config.REDIS_PORT,
    maxRetriesPerRequest: 1,
    commandTimeout: 2000,
  });
  // ioredis reconnects by itself and reports every failed try, so only log changes.
  let connected = true;
  redis.on('error', (error: Error) => {
    if (connected) logger.warn(`Redis unavailable, retrying: ${error.message || error.name}`);
    connected = false;
  });
  redis.on('ready', () => {
    if (!connected) logger.log('Redis connected again');
    connected = true;
  });
  return redis;
}

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: POSTGRES, useFactory: createPostgres, inject: [CONFIG] },
    { provide: REDIS, useFactory: createRedis, inject: [CONFIG] },
  ],
  exports: [CONFIG, POSTGRES, REDIS],
})
export class InfrastructureModule implements OnApplicationShutdown {
  constructor(
    @Inject(POSTGRES) private readonly postgres: pg.Pool,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    this.redis.disconnect();
    await this.postgres.end();
  }
}
