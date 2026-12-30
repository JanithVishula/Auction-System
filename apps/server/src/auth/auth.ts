import { displayNameSchema, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@auction/contracts';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import type { Config } from '../config.js';
import * as schema from '../database/schema.js';
import { CONFIRM_EMAIL_HOURS, RESET_PASSWORD_HOURS } from '../email/email.js';
import type { Database } from '../infrastructure/database.js';
import type { RateLimiter } from '../infrastructure/rate-limiter.js';
import { saveJob } from '../queue/outbox.js';
import { ADDRESS_HEADER } from './handler.js';
import { checkLimits } from './limits.js';

const SIGN_UP = '/sign-up/email';
const UPDATE_USER = '/update-user';

const HOUR = 60 * 60;

/** Better Auth calls the display name `name` in requests and replies. */
function checkProfile(body: Record<string, unknown>, nameRequired: boolean) {
  if (body.image !== undefined) {
    throw new APIError('BAD_REQUEST', {
      code: 'IMAGE_NOT_SUPPORTED',
      message: 'Profile pictures are not supported',
    });
  }
  if (body.name === undefined && !nameRequired) return body;

  const name = displayNameSchema.safeParse(body.name);
  if (!name.success) {
    throw new APIError('BAD_REQUEST', {
      code: 'INVALID_DISPLAY_NAME',
      message: name.error.issues[0]?.message ?? 'Enter a display name',
    });
  }
  return { ...body, name: name.data };
}

export function createAuth(config: Config, database: Database, limiter: RateLimiter) {
  const websiteUrl = (path: string) => new URL(path, config.WEB_URL).href;

  return betterAuth({
    appName: 'Auction Platform',
    secret: config.AUTH_SECRET,
    // The address the browser sees. Requests sent by any other website are refused.
    baseURL: config.WEB_URL,
    basePath: '/api/auth',
    telemetry: { enabled: false },

    database: drizzleAdapter(database, {
      provider: 'pg',
      transaction: true,
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
      },
    }),
    advanced: {
      // Lets PostgreSQL create the IDs.
      database: { generateId: 'uuid' },
      ipAddress: { ipAddressHeaders: [ADDRESS_HEADER] },
      // Better Auth skips this check in tests unless told not to.
      disableOriginCheck: false,
    },
    // Our own limits (limits.ts) also count by email address.
    rateLimit: { enabled: false },

    emailAndPassword: {
      enabled: true,
      // Registering never signs in, so it can give the same reply for a taken email.
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: RESET_PASSWORD_HOURS * HOUR,
      sendResetPassword: ({ user, token }) =>
        saveJob(database, 'email', {
          template: 'reset-password',
          to: user.email,
          url: websiteUrl(`/reset-password?token=${encodeURIComponent(token)}`),
        }),
      // Registering with a taken email looks normal, so tell its owner by email instead.
      onExistingUserSignUp: ({ user }) =>
        saveJob(database, 'email', {
          template: 'already-registered',
          to: user.email,
          url: websiteUrl('/sign-in'),
        }),
    },

    emailVerification: {
      sendOnSignUp: true,
      expiresIn: CONFIRM_EMAIL_HOURS * HOUR,
      sendVerificationEmail: ({ user, url }) =>
        saveJob(database, 'email', { template: 'confirm-email', to: user.email, url }),
    },

    user: {
      fields: { name: 'displayName' },
      // `input: false` stops people from setting these on themselves.
      additionalFields: {
        role: { type: ['user', 'admin'], required: false, defaultValue: 'user', input: false },
        suspendedAt: { type: 'date', required: false, input: false },
      },
    },

    hooks: {
      // Runs before the email is looked up, so errors don't reveal who has an account.
      before: createAuthMiddleware(async (ctx): Promise<unknown> => {
        const input = (ctx.body ?? {}) as Record<string, unknown>;
        const address = ctx.headers?.get(ADDRESS_HEADER) ?? 'unknown';
        await checkLimits(limiter, ctx.path, address, input.email);

        if (ctx.path !== SIGN_UP && ctx.path !== UPDATE_USER) return undefined;
        return { context: { body: checkProfile(input, ctx.path === SIGN_UP) } };
      }),
      // The default reply differs slightly when the email is already registered.
      after: createAuthMiddleware((ctx): Promise<unknown> => {
        const reply = ctx.context.returned;
        const registered = typeof reply === 'object' && reply !== null && 'user' in reply;
        if (ctx.path !== SIGN_UP || !registered) return Promise.resolve();
        return Promise.resolve(ctx.json({ status: true }));
      }),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
