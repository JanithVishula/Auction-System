import type { Health } from '@auction/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { POSTGRES, REDIS } from '../infrastructure/tokens.js';

@Injectable()
export class HealthService {
  constructor(
    @Inject(POSTGRES) private readonly postgres: Pick<Pool, 'query'>,
    @Inject(REDIS) private readonly redis: Pick<Redis, 'ping'>,
  ) {}

  async check(): Promise<Health> {
    const [postgres, redis] = await Promise.all([
      isUp(() => this.postgres.query('select 1')),
      isUp(() => this.redis.ping()),
    ]);
    const status = postgres === 'up' && redis === 'up' ? 'ok' : 'degraded';
    return { status, postgres, redis };
  }
}

async function isUp(probe: () => Promise<unknown>): Promise<'up' | 'down'> {
  try {
    await probe();
    return 'up';
  } catch {
    return 'down';
  }
}
