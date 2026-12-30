import {
  auctionPageSchema,
  ownAuctionSchema,
  ownAuctionSummarySchema,
  publicAuctionSchema,
  type OwnAuction,
} from '@auction/contracts';
import { englishTemplate } from '@auction/engine';
import type { INestApplication } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config.js';
import { createApi } from '../create-api.js';
import { auctions, auditEvents, items, outboxEvents, users } from '../database/schema.js';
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

// Audit events refuse to be deleted one by one, but tests may empty whole tables.
const clearAuctions = () => database.execute(sql`truncate auctions cascade`);

async function clear() {
  await clearAuctions();
  await database.delete(users);
  await database.delete(outboxEvents);
}

afterAll(async () => {
  // Other test files delete users, which is refused while they have auctions.
  await clear();
  await app.close();
});

beforeEach(async () => void (await clearAuctions()));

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

const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

const template = englishTemplate();
const completeRules = {
  ...template,
  format: { ...template.format, startPrice: 500_000, minIncrease: 10_000 },
};

/** A draft with everything it needs. Without a start time, it opens when published. */
async function readyDraft(startAt: string | null = null): Promise<OwnAuction> {
  const { id } = await newDraft();
  const settings = { startAt, endAt: inHours(48), rules: completeRules };
  const { body } = await send('PATCH', `/auctions/${id}`, ann, settings);
  return ownAuctionSchema.parse(body);
}

/** Puts an auction in a status that normally takes time to reach. */
async function setStatus(id: string, status: OwnAuction['status']) {
  const times = { startAt: new Date(Date.now() - HOUR), endAt: new Date(Date.now() + HOUR) };
  const cancelReason = status === 'cancelled' ? 'Sold elsewhere' : null;
  await database
    .update(auctions)
    .set({ status, cancelReason, ...times })
    .where(eq(auctions.id, id));
}

const history = () => database.select().from(auditEvents).orderBy(auditEvents.id);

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

  it.each(['open', 'closed', 'completed', 'cancelled'] as const)(
    'is refused once the auction is %s',
    async (status) => {
      const { id } = await newDraft();
      await setStatus(id, status);
      expect(await send('PATCH', `/auctions/${id}`, ann, { title: 'New' })).toMatchObject(
        failure(409, 'AUCTION_LOCKED'),
      );
      expect((await database.select().from(items))[0]?.title).toBe('Toyota Corolla');
    },
  );
});

describe('publishing', () => {
  it('lists everything that is missing, and changes nothing', async () => {
    const draft = await newDraft();
    const problems = [
      { path: 'endAt', message: 'Choose an end time' },
      { path: 'rules.format.startPrice', message: 'Enter an amount' },
      { path: 'rules.format.minIncrease', message: 'Enter an amount' },
    ];
    expect(await send('GET', `/auctions/${draft.id}/check`, ann)).toMatchObject({
      status: 200,
      body: { problems },
    });
    expect(await send('POST', `/auctions/${draft.id}/publish`, ann)).toMatchObject({
      status: 400,
      body: { code: 'NOT_READY', data: { problems } },
    });
    expect((await send('GET', `/me/auctions/${draft.id}`, ann)).body).toEqual(draft);
    expect(await history()).toEqual([]);
  });

  it('opens at once without a start time', async () => {
    const draft = await readyDraft();
    expect((await send('GET', `/auctions/${draft.id}/check`, ann)).body).toEqual({ problems: [] });

    const { status, body } = await send('POST', `/auctions/${draft.id}/publish`, ann);
    const published = ownAuctionSchema.parse(body);
    expect([status, published.status]).toEqual([200, 'open']);
    expect(Math.abs(Date.parse(published.startAt ?? '') - Date.now())).toBeLessThan(10_000);

    const [event, ...others] = await history();
    expect(others).toEqual([]);
    expect(event).toMatchObject({ auctionId: draft.id, type: 'published', data: published });
    const [owner] = await database.select().from(users).where(eq(users.email, 'ann@example.com'));
    expect(event?.actorId).toBe(owner?.id);
  });

  it('waits for a start time in the future', async () => {
    const startAt = inHours(24);
    const { id } = await readyDraft(startAt);
    expect((await send('POST', `/auctions/${id}/publish`, ann)).body).toMatchObject({
      status: 'scheduled',
      startAt,
    });
  });

  it('happens once, even when asked several times at the same moment', async () => {
    const { id } = await readyDraft();
    const replies = await Promise.all(
      Array.from({ length: 5 }, () => send('POST', `/auctions/${id}/publish`, ann)),
    );
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(await history()).toHaveLength(1);
  });
});

describe('changing a scheduled auction', () => {
  it('is saved and recorded', async () => {
    const { id } = await readyDraft(inHours(24));
    await send('POST', `/auctions/${id}/publish`, ann);
    const changes = { title: 'Corolla', endAt: inHours(72) };
    expect(await send('PATCH', `/auctions/${id}`, ann, changes)).toMatchObject({
      status: 200,
      body: { status: 'scheduled', ...changes },
    });
    expect((await history()).at(-1)).toMatchObject({ type: 'changed', data: changes });
  });

  it('cannot make it incomplete', async () => {
    const { id } = await readyDraft(inHours(24));
    const { body: before } = await send('POST', `/auctions/${id}/publish`, ann);
    for (const changes of [
      { title: 'New', startAt: null },
      { title: 'New', endAt: inHours(1) },
      { title: 'New', rules: englishTemplate() },
    ]) {
      const reply = await send('PATCH', `/auctions/${id}`, ann, changes);
      expect(reply).toMatchObject(failure(400, 'NOT_READY'));
    }
    expect((await send('GET', `/me/auctions/${id}`, ann)).body).toEqual(before);
    expect(await history()).toHaveLength(1);
  });

  it('is refused from its start time, even if it is not marked open yet', async () => {
    const { id } = await newDraft();
    await setStatus(id, 'scheduled');
    expect(await send('PATCH', `/auctions/${id}`, ann, { title: 'New' })).toMatchObject(
      failure(409, 'AUCTION_LOCKED'),
    );
  });
});

describe('cancelling', () => {
  it.each(['scheduled', 'open', 'closed'] as const)(
    'ends a %s auction and keeps the reason',
    async (status) => {
      const { id } = await newDraft();
      await setStatus(id, status);
      const reply = await send('POST', `/auctions/${id}/cancel`, ann, { reason: ' Sold ' });
      expect(reply).toMatchObject({
        status: 200,
        body: { status: 'cancelled', cancelReason: 'Sold' },
      });
      expect((await history()).at(-1)).toMatchObject({
        type: 'cancelled',
        data: { reason: 'Sold', previousStatus: status },
      });
    },
  );

  it.each(['draft', 'completed', 'cancelled'] as const)(
    'is refused for a %s one',
    async (status) => {
      const { id } = await newDraft();
      await setStatus(id, status);
      expect(await send('POST', `/auctions/${id}/cancel`, ann, { reason: 'Sold' })).toMatchObject(
        failure(409, 'CANNOT_CANCEL'),
      );
      expect(await history()).toEqual([]);
    },
  );

  it('needs a reason', async () => {
    const { id } = await readyDraft();
    await send('POST', `/auctions/${id}/publish`, ann);
    for (const body of [undefined, {}, { reason: '  ' }, { reason: 'x'.repeat(501) }]) {
      const reply = await send('POST', `/auctions/${id}/cancel`, ann, body);
      expect(reply).toMatchObject(failure(400, 'INVALID_INPUT'));
    }
    expect((await database.select().from(auctions))[0]?.status).toBe('open');
  });
});

it('keeps a record that cannot be changed or deleted', async () => {
  const { id } = await readyDraft();
  await send('POST', `/auctions/${id}/publish`, ann);
  const before = await history();
  const refused = { cause: { message: 'Audit events cannot be changed or deleted' } };
  await expect(database.update(auditEvents).set({ type: 'x' })).rejects.toMatchObject(refused);
  await expect(database.delete(auditEvents)).rejects.toMatchObject(refused);
  await expect(database.delete(auctions)).rejects.toThrow();
  expect(await history()).toEqual(before);
});

describe('what everyone can see', () => {
  /** Publishes an auction, then moves its times relative to now. */
  async function publish(title: string, start: number, end: number, changes: object = {}) {
    const { id } = await readyDraft();
    await send('PATCH', `/auctions/${id}`, ann, { title, ...changes });
    await send('POST', `/auctions/${id}/publish`, ann);
    const [startAt, endAt] = [new Date(inHours(start)), new Date(inHours(end))];
    await database.update(auctions).set({ startAt, endAt }).where(eq(auctions.id, id));
    return id;
  }

  async function browse(query = '') {
    const { status, body } = await send('GET', `/auctions?${query}`);
    expect(status).toBe(200);
    const { auctions: found, hasMore } = auctionPageSchema.parse(body);
    return { titles: found.map((auction) => auction.title), hasMore, found };
  }

  it('hides drafts completely', async () => {
    const { id } = await readyDraft();
    for (const phase of ['open', 'scheduled', 'ended']) {
      expect((await browse(`phase=${phase}`)).titles).toEqual([]);
    }
    expect(await send('GET', `/auctions/${id}`, ann)).toMatchObject(failure(404, 'NOT_FOUND'));
    expect(await send('GET', '/auctions/nonsense')).toMatchObject(failure(404, 'NOT_FOUND'));
  });

  it('never reveals the reserve price or who the organiser is beyond their name', async () => {
    const reserve = 734_561;
    const rules = { ...completeRules, winners: { ...completeRules.winners, reserve } };
    const id = await publish('Car', -1, 1, { rules, details: [{ name: 'Year', value: '2019' }] });
    const { body } = await send('GET', `/auctions/${id}`);
    expect(body).toEqual(publicAuctionSchema.strict().parse(body));
    expect(body).toMatchObject({
      phase: 'open',
      organiserName: 'Someone',
      startPrice: 500_000,
      minIncrease: 10_000,
      hasReserve: true,
      lateBidSeconds: 120,
      details: [{ name: 'Year', value: '2019' }],
    });
    const { found } = await browse();
    const everything = JSON.stringify([body, found]);
    expect(everything).not.toContain(String(reserve));
    expect(everything).not.toContain('ann@example.com');
  });

  it('sorts auctions into phases by the clock, most urgent first', async () => {
    await publish('Ends later', -1, 5);
    await publish('Ends soon', -1, 1);
    await publish('Starts later', 5, 9);
    await publish('Starts soon', 1, 9);
    await publish('Ended long ago', -9, -5);
    await publish('Just ended', -9, -1);
    const cancelled = await publish('Cancelled', -1, 2);
    await send('POST', `/auctions/${cancelled}/cancel`, ann, { reason: 'Sold' });

    expect((await browse()).titles).toEqual(['Ends soon', 'Ends later']);
    expect((await browse('phase=scheduled')).titles).toEqual(['Starts soon', 'Starts later']);
    const ended = await browse('phase=ended');
    expect(ended.titles).toEqual(['Cancelled', 'Just ended', 'Ended long ago']);
    expect(ended.found.map((auction) => auction.phase)).toEqual(['cancelled', 'ended', 'ended']);
    expect((await send('GET', `/auctions/${cancelled}`)).body).toMatchObject({
      cancelReason: 'Sold',
    });
  });

  it('finds every word, in any order, and treats symbols as plain text', async () => {
    await publish('Toyota Corolla', -1, 1, { description: 'Blue, one owner' });
    await publish('Toyota Yaris', -1, 2, { description: '100% electric_blue' });
    const search = async (q: string) => (await browse(`q=${encodeURIComponent(q)}`)).titles;
    expect(await search('toyota')).toEqual(['Toyota Corolla', 'Toyota Yaris']);
    expect(await search('  BLUE corolla ')).toEqual(['Toyota Corolla']);
    expect(await search('%')).toEqual(['Toyota Yaris']);
    expect(await search('_')).toEqual(['Toyota Yaris']);
    expect(await search('\\')).toEqual([]);
    expect(await search("' or 1=1 --")).toEqual([]);
  });

  it('shows 20 at a time', async () => {
    const id = await publish('Car', -1, 1);
    const [row] = await database.select().from(auctions).where(eq(auctions.id, id));
    if (!row) throw new Error('No auction');
    for (let i = 0; i < 20; i++) {
      const copy = { ...row, id: undefined, endAt: new Date(inHours(2)) };
      const [saved] = await database.insert(auctions).values(copy).returning();
      if (saved) await database.insert(items).values({ auctionId: saved.id, title: `Car ${i}` });
    }
    const [first, second] = [await browse(), await browse('page=2')];
    expect([first.titles.length, first.hasMore]).toEqual([20, true]);
    expect([second.titles.length, second.hasMore]).toEqual([1, false]);
    expect(new Set([...first.titles, ...second.titles]).size).toBe(21);
  });

  it.each(['page=0', 'page=x', 'phase=draft', `q=${'x'.repeat(101)}`])(
    'refuses the query %s',
    async (query) => {
      const reply = await send('GET', `/auctions?${query}`);
      expect(reply).toMatchObject(failure(400, 'INVALID_INPUT'));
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
        send('GET', `/auctions/${target}/check`, ben),
        send('POST', `/auctions/${target}/publish`, ben),
        send('POST', `/auctions/${target}/cancel`, ben, { reason: 'Mine now' }),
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
        send('GET', `/auctions/${id}/check`, cookie),
        send('POST', `/auctions/${id}/publish`, cookie),
        send('POST', `/auctions/${id}/cancel`, cookie, { reason: 'Sold' }),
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
