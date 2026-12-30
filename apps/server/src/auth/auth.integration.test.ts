import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config.js';
import { createApi } from '../create-api.js';
import { accounts, outboxEvents, sessions, users } from '../database/schema.js';
import type { Email } from '../email/email.js';
import type { Database } from '../infrastructure/database.js';
import { CONFIG, DATABASE, REDIS } from '../infrastructure/tokens.js';
import { LIMITS } from './limits.js';

let app: INestApplication;
let database: Database;
let redis: Redis;
let config: Config;
let base: string;

beforeAll(async () => {
  app = await createApi({ logger: ['error'] });
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/auth`;
  database = app.get(DATABASE);
  redis = app.get(REDIS);
  config = app.get(CONFIG);
});

afterAll(() => app.close());

beforeEach(async () => {
  await database.delete(users);
  await database.delete(outboxEvents);
  await redis.flushdb();
});

const EMAIL = 'ann@example.com';
const PASSWORD = 'correct horse';

interface Reply {
  status: number;
  text: string;
  body: { code?: string; user?: Record<string, unknown> } | null;
  headers: Headers;
}

async function send(path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { origin: config.WEB_URL, 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await response.text();
  const reply: Reply = {
    status: response.status,
    text,
    body: text ? (JSON.parse(text) as Reply['body']) : null,
    headers: response.headers,
  };
  return reply;
}

const register = (changes: Record<string, unknown> = {}) =>
  send('/sign-up/email', { name: 'Ann', email: EMAIL, password: PASSWORD, ...changes });

const signIn = (changes: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  send('/sign-in/email', { email: EMAIL, password: PASSWORD, ...changes }, headers);

async function signedInCookie(): Promise<string> {
  const cookie = (await signIn()).headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('Not signed in');
  return cookie;
}

const session = async (cookie: string) => (await send('/get-session', undefined, { cookie })).body;

async function savedEmail(template: Email['template']): Promise<Email> {
  const events = await database.select().from(outboxEvents);
  const email = events.map((event) => event.data as Email).find((e) => e.template === template);
  if (!email) throw new Error(`No ${template} email was saved`);
  return email;
}

describe('registering', () => {
  it('creates an unconfirmed user with a hashed password', async () => {
    const reply = await register({ name: '  Ann  ', email: 'Ann@Example.com' });
    expect(reply).toMatchObject({ status: 200, body: { status: true } });
    expect(reply.headers.get('set-cookie')).toBeNull();

    const [user] = await database.select().from(users);
    expect(user).toMatchObject({
      email: EMAIL,
      displayName: 'Ann',
      emailVerified: false,
      role: 'user',
    });
    const [account] = await database.select().from(accounts);
    expect(account?.password).toMatch(/^\S{100,}$/);
    expect(account?.password).not.toContain(PASSWORD);
  });

  it('does not reveal that an email is taken, but tells its owner', async () => {
    const first = await register();
    const second = await register({ name: 'Eve', password: 'other password' });
    expect([second.status, second.text]).toEqual([first.status, first.text]);
    expect(await database.select().from(users)).toHaveLength(1);
    expect(await savedEmail('already-registered')).toMatchObject({ to: EMAIL });
    expect((await signIn()).status).toBe(200);
  });

  it.each([
    ['an empty name', { name: '  ' }],
    ['a long name', { name: 'x'.repeat(51) }],
    ['a short password', { password: 'short' }],
    ['a long password', { password: 'x'.repeat(129) }],
    ['a bad email', { email: 'nope' }],
    ['a picture', { image: 'http://example.com/a.png' }],
  ])('refuses %s', async (_, changes) => {
    const reply = await register(changes);
    expect(reply.status).toBe(400);
    expect(reply.body?.code).toBeTruthy();
    expect(await database.select().from(users)).toHaveLength(0);
  });

  it('never lets anyone choose their own role', async () => {
    await register({ role: 'admin' });
    const cookie = await signedInCookie();
    expect((await send('/update-user', { role: 'admin' }, { cookie })).status).toBe(400);
    expect((await database.select().from(users))[0]?.role).toBe('user');
  });
});

describe('signing in and out', () => {
  beforeEach(async () => void (await register()));

  it('gives a cookie that scripts and other websites cannot use', async () => {
    const reply = await signIn();
    expect(reply.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(reply.headers.get('set-cookie')).toMatch(/SameSite=Lax/i);
  });

  it('answers the same for a wrong password and an unknown email', async () => {
    const wrong = await signIn({ password: 'wrong password' });
    const unknown = await signIn({ email: 'nobody@example.com' });
    expect(wrong.status).toBe(401);
    expect([unknown.status, unknown.text]).toEqual([wrong.status, wrong.text]);
  });

  it('refuses a changed cookie', async () => {
    const cookie = await signedInCookie();
    expect(await session(cookie)).toMatchObject({ user: { name: 'Ann' } });
    expect(await session(`${cookie.slice(0, -8)}AAAAAAAA`)).toBeNull();
  });

  it('ends access as soon as the session row is gone', async () => {
    const cookie = await signedInCookie();
    await database.delete(sessions);
    expect(await session(cookie)).toBeNull();
  });

  it('refuses requests from other websites', async () => {
    const cookie = await signedInCookie();
    const reply = await send('/sign-out', {}, { cookie, origin: 'https://evil.example' });
    expect(reply.status).toBe(403);
    expect(await session(cookie)).not.toBeNull();
  });

  it('signs out', async () => {
    const cookie = await signedInCookie();
    expect((await send('/sign-out', {}, { cookie })).status).toBe(200);
    expect(await session(cookie)).toBeNull();
  });

  it('changes the display name only when signed in', async () => {
    const cookie = await signedInCookie();
    expect((await send('/update-user', { name: 'Eve' })).status).toBe(401);
    expect((await send('/update-user', { name: ' Annie ' }, { cookie })).status).toBe(200);
    expect(await session(cookie)).toMatchObject({ user: { name: 'Annie' } });
  });
});

describe('links in emails', () => {
  beforeEach(async () => void (await register()));

  it('confirms the email address', async () => {
    const { pathname, search } = new URL((await savedEmail('confirm-email')).url);
    const path = pathname.replace('/api/auth', '');

    await send(`${path}?token=wrong&callbackURL=/`);
    expect((await database.select().from(users))[0]?.emailVerified).toBe(false);
    await send(path + search);
    expect((await database.select().from(users))[0]?.emailVerified).toBe(true);
  });

  it('resets the password once and signs out every browser', async () => {
    const cookie = await signedInCookie();
    await send('/request-password-reset', { email: EMAIL });
    const token = new URL((await savedEmail('reset-password')).url).searchParams.get('token');

    const reset = () => send('/reset-password', { token, newPassword: 'brand new pass' });
    expect((await reset()).status).toBe(200);
    expect((await reset()).status).toBe(400);
    expect(await session(cookie)).toBeNull();
    expect((await signIn()).status).toBe(401);
    expect((await signIn({ password: 'brand new pass' })).status).toBe(200);
  });

  it('does not reveal whether an email has an account', async () => {
    const known = await send('/request-password-reset', { email: EMAIL });
    const unknown = await send('/request-password-reset', { email: 'nobody@example.com' });
    expect([unknown.status, unknown.text]).toEqual([known.status, known.text]);
    const events = await database.select().from(outboxEvents);
    expect(events.filter((event) => (event.data as Email).to !== EMAIL)).toEqual([]);
  });
});

describe('limits', () => {
  const EMAIL_MAX = LIMITS['/sign-in/email']?.email?.max ?? 0;
  const SENT_MAX = LIMITS['/request-password-reset']?.email?.max ?? 0;

  it('stops password guessing, even with the right password at the end', async () => {
    await register();
    const guesses = await Promise.all(
      Array.from({ length: EMAIL_MAX }, () => signIn({ password: 'wrong password' })),
    );
    expect(new Set(guesses.map((guess) => guess.status))).toEqual(new Set([401]));

    const blocked = await signIn();
    expect(blocked).toMatchObject({ status: 429, body: { code: 'TOO_MANY_REQUESTS' } });
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);

    // Someone else on the same network can still sign in.
    await register({ email: 'ben@example.com' });
    expect((await signIn({ email: 'ben@example.com' })).status).toBe(200);
  });

  it('counts by network address, which a caller cannot fake', async () => {
    const max = LIMITS['/sign-in/email']?.address.max ?? 0;
    const tries = await Promise.all(
      Array.from({ length: max + 1 }, (_, i) =>
        signIn(
          { email: `user${i}@example.com` },
          { 'x-forwarded-for': `10.0.0.${i}`, 'x-client-address': `10.0.0.${i}` },
        ),
      ),
    );
    expect(tries.filter((reply) => reply.status === 429)).toHaveLength(1);
  });

  it('limits emails to one address across every form that sends them', async () => {
    await register();
    for (let sent = 1; sent < SENT_MAX; sent++) {
      expect((await send('/request-password-reset', { email: EMAIL })).status).toBe(200);
    }
    expect((await send('/request-password-reset', { email: EMAIL })).status).toBe(429);
    expect((await send('/send-verification-email', { email: EMAIL })).status).toBe(429);
    expect((await register()).status).toBe(429);
    expect(await database.select().from(outboxEvents)).toHaveLength(SENT_MAX);
  });

  it('allows tries again once the counter has expired', async () => {
    await register();
    await signIn();
    const keys = await redis.keys('rate:sign-in-*');
    expect(keys).toHaveLength(2);
    expect(keys.join()).not.toContain('example.com');
    for (const key of keys) expect(await redis.ttl(key)).toBeGreaterThan(0);
  });
});

describe('the database', () => {
  it('removes sessions and accounts with their user', async () => {
    await register();
    await signIn();
    await database.delete(users).where(eq(users.email, EMAIL));
    expect(await database.select().from(sessions)).toHaveLength(0);
    expect(await database.select().from(accounts)).toHaveLength(0);
  });

  it('refuses an email address with capital letters', async () => {
    const insert = database.insert(users).values({ email: 'Ann@example.com', displayName: 'Ann' });
    await expect(insert).rejects.toMatchObject({ cause: { constraint: 'users_email_lowercase' } });
  });
});
