import { ownAuctionSchema, ownAuctionSummarySchema, type OwnAuction } from '@auction/contracts';
import { englishTemplate } from '@auction/engine';
import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config.js';
import { createApi } from '../create-api.js';
import { auctions, items, outboxEvents, users } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';
import { CONFIG, DATABASE, REDIS } from '../infrastructure/tokens.js';

let app: INestApplication;
let database: Database;
let website: string;
let base: string;
let ann: string;
let ben: string;

beforeAll(async () => {
  app = await createApi({ logger: ['error'] });
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api`;
  database = app.get(DATABASE);
  website = app.get<Config>(CONFIG).WEB_URL;
  await clear();
  await app.get<Redis>(REDIS).flushdb();
  [ann, ben] = await Promise.all([signedIn('ann@example.com'), signedIn('ben@example.com')]);
});

async function clear() {
  await database.delete(auctions);
  await database.delete(users);
  await database.delete(outboxEvents);
}

afterAll(async () => {
  // Other test files delete users, which is refused while they have auctions.
  await clear();
  await app.close();
});

beforeEach(async () => void (await database.delete(auctions)));

async function send(
  method: string,
  path: string,
  cookie = '',
  body?: unknown,
  origin: string | null = website,
) {
  const response = await fetch(base + path, {
    method,
    headers: { cookie, 'content-type': 'application/json', ...(origin && { origin }) },
    body: body === undefined ? undefined : JSON.stringify(body),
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

async function newDraft(cookie = ann, title = 'Toyota Corolla'): Promise<OwnAuction> {
  const { status, body } = await send('POST', '/auctions', cookie, { title });
  expect(status).toBe(201);
  return ownAuctionSchema.parse(body);
}

const failure = (status: number, code: string) => ({ status, body: { code } });

describe('creating a draft', () => {
  it('starts with the English template', async () => {
    expect(await newDraft(ann, '  Toyota Corolla  ')).toMatchObject({
      status: 'draft',
      title: 'Toyota Corolla',
      description: '',
      details: [],
      startAt: null,
      endAt: null,
      rules: englishTemplate(),
    });
  });

  it('needs a confirmed email address', async () => {
    const eve = await signedIn('eve@example.com', false);
    expect(await send('POST', '/auctions', eve, { title: 'Car' })).toMatchObject(
      failure(403, 'EMAIL_NOT_CONFIRMED'),
    );
    expect(await database.select().from(auctions)).toHaveLength(0);
  });

  it('cannot be done for someone else or skip the draft stage', async () => {
    for (const extra of [{ organiserId: crypto.randomUUID() }, { status: 'open' }]) {
      const reply = await send('POST', '/auctions', ann, { title: 'Car', ...extra });
      expect(reply).toMatchObject(failure(400, 'INVALID_INPUT'));
    }
  });
});

describe('editing a draft', () => {
  const changes = {
    title: 'Toyota Corolla 2019',
    description: 'One owner.\nServiced every year. 🚗',
    details: [{ name: 'Mileage', value: '42,000 km' }],
    startAt: '2027-01-10T09:00:00.000Z',
    endAt: '2027-01-17T09:00:00.000Z',
    rules: {
      ...englishTemplate(),
      format: { ...englishTemplate().format, startPrice: 500_000, minIncrease: 10_000 },
    },
  };

  it('saves every field, and leaves out-of-request fields alone', async () => {
    const draft = await newDraft();
    const saved = await send('PATCH', `/auctions/${draft.id}`, ann, changes);
    expect(saved).toMatchObject({ status: 200, body: changes });

    await send('PATCH', `/auctions/${draft.id}`, ann, { title: 'Corolla', startAt: null });
    const { body } = await send('GET', `/me/auctions/${draft.id}`, ann);
    expect(ownAuctionSchema.parse(body)).toMatchObject({
      ...changes,
      title: 'Corolla',
      startAt: null,
    });
  });

  it('understands times from other time zones', async () => {
    const { id } = await newDraft();
    const reply = await send('PATCH', `/auctions/${id}`, ann, {
      endAt: '2027-01-17T14:30:00+05:30',
    });
    expect(reply.body).toMatchObject({ endAt: '2027-01-17T09:00:00.000Z' });
  });

  it('names every wrong field and saves nothing', async () => {
    const draft = await newDraft();
    const rules = englishTemplate();
    const reply = await send('PATCH', `/auctions/${draft.id}`, ann, {
      title: ' ',
      description: 'Good part\u0000',
      details: [{ name: 'Broken \ud83d', value: 'x' }],
      endAt: 'tomorrow',
      rules: { ...rules, format: { ...rules.format, startPrice: 0.5 } },
    });
    expect(reply).toMatchObject(failure(400, 'INVALID_INPUT'));
    const { problems } = (reply.body as { data: { problems: { path: string }[] } }).data;
    expect(problems.map((problem) => problem.path)).toEqual([
      'title',
      'description',
      'details.0.name',
      'endAt',
      'rules.format.startPrice',
    ]);
    expect((await send('GET', `/me/auctions/${draft.id}`, ann)).body).toEqual(draft);
  });

  it.each(['scheduled', 'open', 'closed', 'completed', 'cancelled'] as const)(
    'is refused once the auction is %s',
    async (status) => {
      const { id } = await newDraft();
      await database.update(auctions).set({ status }).where(eq(auctions.id, id));
      expect(await send('PATCH', `/auctions/${id}`, ann, { title: 'New' })).toMatchObject(
        failure(409, 'AUCTION_LOCKED'),
      );
      expect((await database.select().from(items))[0]?.title).toBe('Toyota Corolla');
    },
  );
});

describe('access', () => {
  it('shows people only their own auctions, last changed first', async () => {
    const first = await newDraft(ann, 'First');
    await newDraft(ann, 'Second');
    await newDraft(ben, 'Not Ann’s');
    await send('PATCH', `/auctions/${first.id}`, ann, { description: 'Changed' });

    const { body } = await send('GET', '/me/auctions', ann);
    const list = ownAuctionSummarySchema.array().parse(body);
    expect(list.map((auction) => auction.title)).toEqual(['First', 'Second']);
  });

  it('answers the same for another person’s auction and one that does not exist', async () => {
    const { id } = await newDraft();
    const replies = await Promise.all(
      [id, crypto.randomUUID(), 'nonsense'].flatMap((target) => [
        send('GET', `/me/auctions/${target}`, ben),
        send('PATCH', `/auctions/${target}`, ben, { title: 'Mine now' }),
      ]),
    );
    for (const reply of replies) expect(reply).toMatchObject(failure(404, 'NOT_FOUND'));
    expect((await database.select().from(items))[0]?.title).toBe('Toyota Corolla');
  });

  it('needs a signed-in user who is not suspended', async () => {
    const { id } = await newDraft();
    const requests = (cookie: string) =>
      Promise.all([
        send('POST', '/auctions', cookie, { title: 'Car' }),
        send('PATCH', `/auctions/${id}`, cookie, { title: 'Car' }),
        send('GET', '/me/auctions', cookie),
        send('GET', `/me/auctions/${id}`, cookie),
      ]);
    for (const reply of await requests('')) {
      expect(reply).toMatchObject(failure(401, 'SIGN_IN_REQUIRED'));
    }

    const sam = await signedIn('sam@example.com');
    await database
      .update(users)
      .set({ suspendedAt: new Date() })
      .where(eq(users.email, 'sam@example.com'));
    for (const reply of await requests(sam)) {
      expect(reply).toMatchObject(failure(403, 'SUSPENDED'));
    }
  });

  it('refuses changes sent by other websites', async () => {
    const { id } = await newDraft();
    for (const origin of ['https://evil.example', 'null', null]) {
      const replies = await Promise.all([
        send('POST', '/auctions', ann, { title: 'Car' }, origin),
        send('PATCH', `/auctions/${id}`, ann, { title: 'Car' }, origin),
      ]);
      for (const reply of replies) expect(reply).toMatchObject(failure(403, 'WRONG_ORIGIN'));
    }
    expect(await database.select().from(auctions)).toHaveLength(1);
  });
});
