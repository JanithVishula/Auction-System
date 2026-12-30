import type { INestApplication } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Config } from '../config.js';
import { createApi } from '../create-api.js';
import { outboxEvents, users } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';
import { CONFIG, DATABASE, REDIS } from '../infrastructure/tokens.js';

/** Runs the real API on a free port, with an empty database. */
export async function startTestApi() {
  const app: INestApplication = await createApi({ logger: ['error'] });
  await app.listen(0, '127.0.0.1');
  const base = `${await app.getUrl()}/api`;
  const database = app.get<Database>(DATABASE);
  const website = app.get<Config>(CONFIG).WEB_URL;

  // Audit events refuse to be deleted one by one, but tests may empty whole tables.
  const clearAuctions = () => database.execute(sql`truncate auctions cascade`);
  async function clear() {
    await clearAuctions();
    await database.delete(users);
    await database.delete(outboxEvents);
  }
  await clear();
  await app.get<Redis>(REDIS).flushdb();

  /** Sends JSON, or a form with files. */
  async function send(
    method: string,
    path: string,
    cookie = '',
    body?: unknown,
    origin: string | null = website,
  ) {
    const isForm = body instanceof FormData;
    const response = await fetch(base + path, {
      method,
      headers: {
        cookie,
        ...(!isForm && { 'content-type': 'application/json' }),
        ...(origin && { origin }),
      },
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json(), response };
  }

  /** Registers someone and returns their sign-in cookie. */
  async function signedIn(email: string, emailVerified = true): Promise<string> {
    const password = 'correct horse';
    await send('POST', '/auth/sign-up/email', '', { name: 'Someone', email, password });
    await database.update(users).set({ emailVerified }).where(eq(users.email, email));
    const { response } = await send('POST', '/auth/sign-in/email', '', { email, password });
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    if (!cookie) throw new Error('Not signed in');
    return cookie;
  }

  async function close() {
    // Other test files delete users, which is refused while they have auctions.
    await clear();
    await app.close();
  }

  return { app, base, database, send, signedIn, clearAuctions, close };
}

export type TestApi = Awaited<ReturnType<typeof startTestApi>>;

export const failure = (status: number, code: string) => ({ status, body: { code } });
