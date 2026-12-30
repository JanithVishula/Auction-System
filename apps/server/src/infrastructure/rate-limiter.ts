import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from './tokens.js';

export interface Limit {
  /** Names the thing being counted, such as "sign-in". */
  name: string;
  max: number;
  windowSeconds: number;
}

/**
 * Counts tries in Redis. Each counter deletes itself when its time window ends, and is
 * shared by every copy of the API.
 */
@Injectable()
export class RateLimiter {
  private readonly logger = new Logger('RateLimiter');

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Counts one try by `who`. Returns the seconds to wait, or 0 if the try is allowed. */
  async hit({ name, max, windowSeconds }: Limit, who: string): Promise<number> {
    // Limits are off while Redis is down: people can still sign in, and PostgreSQL
    // still checks every password.
    if (this.redis.status !== 'ready') return 0;

    // Hashed so that Redis holds no email addresses.
    const key = `rate:${name}:${createHash('sha256').update(who).digest('hex')}`;
    try {
      const replies = await this.redis
        .multi()
        .incr(key)
        .expire(key, windowSeconds, 'NX')
        .ttl(key)
        .exec();
      const count = Number(replies?.[0]?.[1]);
      const secondsLeft = Number(replies?.[2]?.[1]);
      return count > max ? Math.max(secondsLeft, 1) : 0;
    } catch (error) {
      this.logger.warn(`Limit not checked: ${error instanceof Error ? error.message : 'unknown'}`);
      return 0;
    }
  }
}
