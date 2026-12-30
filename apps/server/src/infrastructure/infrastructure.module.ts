import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import type pg from 'pg';
import { loadConfig, type Config } from '../config.js';
import { createDatabase } from './database.js';
import { createPostgres } from './postgres.js';
import { RateLimiter } from './rate-limiter.js';
import { CONFIG, DATABASE, POSTGRES, REDIS } from './tokens.js';

const logger = new Logger('Infrastructure');

function createRedis(config: Config): Redis {
  const redis = new Redis({
    host: config.REDIS_HOST,
    port: config.REDIS_PORT,
    db: config.REDIS_DB,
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
    { provide: DATABASE, useFactory: createDatabase, inject: [POSTGRES] },
    { provide: REDIS, useFactory: createRedis, inject: [CONFIG] },
    RateLimiter,
  ],
  exports: [CONFIG, DATABASE, POSTGRES, REDIS, RateLimiter],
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
