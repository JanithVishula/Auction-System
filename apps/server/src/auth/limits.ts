import { APIError } from 'better-auth/api';
import type { Limit, RateLimiter } from '../infrastructure/rate-limiter.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

interface PathLimits {
  /** Tries from one network address. Generous, as a whole campus may share one. */
  address: Limit;
  /** Tries for one email address, wherever they come from. */
  email?: Limit;
}

// Stops someone from filling another person's inbox. Shared by every request that sends email.
const emailsSent: Limit = { name: 'emails-sent', max: 10, windowSeconds: HOUR };
const emailRequests: Limit = { name: 'email-requests', max: 30, windowSeconds: 10 * MINUTE };

export const LIMITS: Record<string, PathLimits> = {
  '/sign-in/email': {
    address: { name: 'sign-in-address', max: 60, windowSeconds: MINUTE },
    // Slows password guessing. A lower limit would make it easy to lock someone else out.
    email: { name: 'sign-in-email', max: 50, windowSeconds: HOUR },
  },
  '/sign-up/email': {
    address: { name: 'sign-up', max: 30, windowSeconds: 10 * MINUTE },
    email: emailsSent,
  },
  '/send-verification-email': { address: emailRequests, email: emailsSent },
  '/request-password-reset': { address: emailRequests, email: emailsSent },
  '/reset-password': { address: { name: 'reset-password', max: 30, windowSeconds: 10 * MINUTE } },
};

/** Throws a 429 error if this request goes over a limit. */
export async function checkLimits(
  limiter: Pick<RateLimiter, 'hit'>,
  path: string,
  address: string,
  email: unknown,
): Promise<void> {
  const limits = LIMITS[path];
  if (!limits) return;

  let wait = await limiter.hit(limits.address, address);
  if (wait === 0 && limits.email && typeof email === 'string') {
    // Counted whether or not the account exists, so the limit does not reveal it.
    wait = await limiter.hit(limits.email, email.trim().toLowerCase());
  }
  if (wait === 0) return;

  const minutes = Math.ceil(wait / MINUTE);
  throw new APIError(
    'TOO_MANY_REQUESTS',
    {
      code: 'TOO_MANY_REQUESTS',
      message: `Too many tries. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      data: { retryAfterSeconds: wait },
    },
    { 'Retry-After': String(wait) },
  );
}
