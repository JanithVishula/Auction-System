import { auctionResultsSchema } from '@auction/contracts';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClockService } from '../clock/clock.service.js';
import type { Config } from '../config.js';
import { auctions, outboxEvents, users } from '../database/schema.js';
import type { Email } from '../email/email.js';
import { CONFIG, REDIS } from '../infrastructure/tokens.js';
import { carSales } from '../testing/car-sale.js';
import { failure, startTestApi, type TestApi } from '../testing/test-api.js';

let api: TestApi;
let database: TestApi['database'];
let sales: ReturnType<typeof carSales>;
let clock: ClockService;
let ann: string;
let ben: string;
let cat: string;
let dan: string;

beforeAll(async () => {
  api = await startTestApi();
  ({ database } = api);
  [ann, ben, cat, dan] = await Promise.all([
    api.signedIn('ann@example.com'),
    api.signedIn('ben@example.com'),
    api.signedIn('cat@example.com'),
    api.signedIn('dan@example.com'),
  ]);
  for (const name of ['Ann', 'Ben', 'Cat', 'Dan']) {
    const email = `${name.toLowerCase()}@example.com`;
    await database.update(users).set({ displayName: name }).where(eq(users.email, email));
  }
  sales = carSales(api, ann);
  clock = new ClockService(database, api.app.get<Config>(CONFIG));
  vi.spyOn(clock['logger'], 'log').mockReturnValue();
});
afterAll(() => api.close());
beforeEach(async () => {
  await api.clearAuctions();
  await database.delete(outboxEvents);
  await api.app.get<Redis>(REDIS).flushdb();
});

const results = (id: string, cookie: string) => api.send('GET', `/auctions/${id}/results`, cookie);

const emails = async () => {
  const rows = await database.select().from(outboxEvents);
  return rows.map(({ data }) => data as Email).sort((one, other) => one.to.localeCompare(other.to));
};

/** Ben bids $5,000, Cat $5,200, and Dan only joins. */
async function withBids(options?: Parameters<typeof sales.publish>[0]) {
  const id = await sales.publish(options);
  for (const who of [ben, cat, dan]) await sales.join(id, who);
  expect((await sales.bid(id, ben, 500_000)).status).toBe(201);
  expect((await sales.bid(id, cat, 520_000)).status).toBe(201);
  return id;
}

async function end(id: string) {
  await sales.moveTimes(id, -60, -0.01);
  await clock.tick();
}

describe('results', () => {
  it('give each person exactly what they may see', async () => {
    const id = await withBids();
    await end(id);
    const lost = { bidder: 'Bidder 1', outcome: 'lost', code: 'OUTBID' };
    const won = { bidder: 'Bidder 2', outcome: 'won', code: 'HIGHEST_BID' };
    const common = { final: true, winningBid: 520_000 };

    const forAnn = await results(id, ann);
    expect(forAnn.body).toEqual(auctionResultsSchema.strict().parse(forAnn.body));
    expect(forAnn.body).toEqual({
      ...common,
      results: [lost, won],
      contact: { name: 'Cat', email: 'cat@example.com' },
    });
    expect((await results(id, cat)).body).toEqual({
      ...common,
      results: [won],
      contact: { name: 'Ann', email: 'ann@example.com' },
    });
    expect((await results(id, ben)).body).toEqual({ ...common, results: [lost], contact: null });
    expect((await results(id, dan)).body).toEqual({ ...common, results: [], contact: null });
  });

  it('reveal nobody’s contact details when nobody wins', async () => {
    const id = await withBids({ reserve: 734_561 });
    await end(id);
    for (const who of [ann, ben, cat]) {
      const { body } = await results(id, who);
      expect(body).toMatchObject({ final: true, winningBid: null, contact: null });
      expect(JSON.stringify(body)).toContain('RESERVE_NOT_MET');
      expect(JSON.stringify(body)).not.toContain('734561');
    }
  });

  it('are not final, and show no contact details, before the auction is closed', async () => {
    const id = await withBids();
    const nothing = { final: false, winningBid: null, results: [], contact: null };
    expect((await results(id, ann)).body).toEqual(nothing);
    await sales.moveTimes(id, -60, -0.01);
    expect((await results(id, cat)).body).toEqual(nothing);
  });

  it('are only for people in the auction', async () => {
    const id = await sales.publish();
    await end(id);
    expect(await results(id, ben)).toMatchObject(failure(403, 'NOT_A_PARTICIPANT'));
    expect(await results(id, '')).toMatchObject(failure(401, 'SIGN_IN_REQUIRED'));
    expect(await results(crypto.randomUUID(), ben)).toMatchObject(failure(404, 'NOT_FOUND'));
  });
});

describe('emails', () => {
  it('tell the organiser and every bidder how it ended, once', async () => {
    const id = await withBids();
    expect(await emails()).toEqual([]);
    await end(id);
    await clock.tick();
    const found = await emails();
    expect(found.map(({ to, template }) => [to, template])).toEqual([
      ['ann@example.com', 'auction-ended'],
      ['ben@example.com', 'auction-lost'],
      ['cat@example.com', 'auction-won'],
    ]);
    for (const email of found) {
      expect(email).toMatchObject({ title: 'Toyota Corolla', winningBid: 520_000 });
      expect(email.url).toBe(`${api.app.get<Config>(CONFIG).WEB_URL}/auctions/${id}`);
    }
  });

  it('tell the organiser when nobody bid', async () => {
    await end(await sales.publish());
    expect(await emails()).toMatchObject([
      { to: 'ann@example.com', template: 'auction-ended', winningBid: null, hasBids: false },
    ]);
  });

  it('tell everyone who joined about a cancellation', async () => {
    const id = await withBids();
    await api.send('POST', `/auctions/${id}/cancel`, ann, { reason: 'Secret words' });
    const found = await emails();
    expect(found.map(({ to, template }) => [to, template])).toEqual([
      ['ben@example.com', 'auction-cancelled'],
      ['cat@example.com', 'auction-cancelled'],
      ['dan@example.com', 'auction-cancelled'],
    ]);
    // The reason is on the website, so the platform cannot be used to send any text by email.
    expect(JSON.stringify(found)).not.toContain('Secret words');
  });

  it('are not needed when nobody joined a cancelled auction', async () => {
    const id = await sales.publish();
    const reply = await api.send('POST', `/auctions/${id}/cancel`, ann, { reason: 'Sold' });
    expect(reply.status).toBe(200);
    expect(await emails()).toEqual([]);
  });

  it('are saved together with the result, or not at all', async () => {
    const id = await withBids();
    const report = vi.spyOn(clock['logger'], 'error').mockReturnValue();
    await database.execute(sql`alter table outbox_events add constraint no_jobs check (false)`);
    try {
      await end(id);
      const [row] = await database.select().from(auctions).where(eq(auctions.id, id));
      expect(row?.status).toBe('open');
      expect(report).toHaveBeenCalledOnce();
    } finally {
      await database.execute(sql`alter table outbox_events drop constraint no_jobs`);
    }
    await clock.tick();
    expect((await results(id, cat)).body).toMatchObject({ final: true });
    expect(await emails()).toHaveLength(3);
  });
});
