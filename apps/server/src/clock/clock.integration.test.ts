import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { asc, eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../config.js';
import { auctions, auditEvents, outboxEvents, participants, results } from '../database/schema.js';
import { CONFIG, REDIS } from '../infrastructure/tokens.js';
import { carSales } from '../testing/car-sale.js';
import { deleteEmailsTo, emailsTo } from '../testing/mailpit.js';
import { failure, startTestApi, type TestApi } from '../testing/test-api.js';
import { WorkerModule } from '../worker.module.js';
import { ClockService } from './clock.service.js';

// New addresses each time, because one test really sends emails.
const people = ['ann', 'ben', 'cat'].map((name) => `${name}-${randomUUID()}@example.com`) as [
  string,
  string,
  string,
];

let api: TestApi;
let database: TestApi['database'];
let sales: ReturnType<typeof carSales>;
let clock: ClockService;
let config: Config;
let ann: string;
let ben: string;
let cat: string;

beforeAll(async () => {
  api = await startTestApi();
  ({ database } = api);
  const [first, second, third] = people;
  [ann, ben, cat] = await Promise.all([
    api.signedIn(first),
    api.signedIn(second),
    api.signedIn(third),
  ]);
  sales = carSales(api, ann);
  // Not started, so that each test decides when it runs.
  config = api.app.get<Config>(CONFIG);
  clock = new ClockService(database, config);
  vi.spyOn(clock['logger'], 'log').mockReturnValue();
  vi.spyOn(clock['logger'], 'warn').mockReturnValue();
});
afterAll(async () => {
  await Promise.all(people.map(deleteEmailsTo));
  await api.close();
});
beforeEach(async () => {
  await api.clearAuctions();
  await database.delete(outboxEvents);
  await api.app.get<Redis>(REDIS).flushdb();
});

const statusOf = async (id: string) =>
  (await database.select().from(auctions).where(eq(auctions.id, id)))[0]?.status;

/** Each bidder's result, in the order in which they joined. */
const outcomes = () =>
  database
    .select({
      number: participants.number,
      outcome: results.outcome,
      price: results.price,
      code: results.reasonCode,
      data: results.reasonData,
    })
    .from(results)
    .innerJoin(participants, eq(participants.id, results.participantId))
    .orderBy(asc(participants.number));

const clockEvents = async () =>
  (await database.select().from(auditEvents).orderBy(auditEvents.id)).filter(
    ({ type }) => type === 'opened' || type === 'completed',
  );

/** Ben bids $5,000 and Cat $5,200. */
async function withBids(options?: Parameters<typeof sales.publish>[0]) {
  const id = await sales.publish(options);
  await sales.join(id, ben);
  await sales.join(id, cat);
  expect((await sales.bid(id, ben, 500_000)).status).toBe(201);
  expect((await sales.bid(id, cat, 520_000)).status).toBe(201);
  return id;
}

describe('opening', () => {
  it('happens at the start time, and not before', async () => {
    const id = await sales.publish({ startsIn: 1 });
    await clock.tick();
    expect(await statusOf(id)).toBe('scheduled');

    await sales.moveTimes(id, -0.01, 60);
    await clock.tick();
    await clock.tick();
    expect(await statusOf(id)).toBe('open');
    expect(await clockEvents()).toMatchObject([{ type: 'opened', auctionId: id, actorId: null }]);
  });
});

describe('closing', () => {
  it('saves a result for everyone with a bid', async () => {
    const id = await withBids();
    await clock.tick();
    expect(await statusOf(id)).toBe('open');

    await sales.moveTimes(id, -60, -0.01);
    await clock.tick();
    expect(await statusOf(id)).toBe('completed');
    expect(await outcomes()).toEqual([
      { number: 1, outcome: 'lost', price: null, code: 'OUTBID', data: { winningBid: 520_000 } },
      { number: 2, outcome: 'won', price: 520_000, code: 'HIGHEST_BID', data: {} },
    ]);
    const [event, ...others] = await clockEvents();
    expect(others).toEqual([]);
    expect(event).toMatchObject({ type: 'completed', actorId: null });
    expect((event?.data as { results: unknown[] }).results).toHaveLength(2);
    expect(await sales.view(id)).toMatchObject({ phase: 'ended', currentPrice: 520_000 });
  });

  it('has no winner below the reserve price', async () => {
    const id = await withBids({ reserve: 520_001 });
    await sales.moveTimes(id, -60, -0.01);
    await clock.tick();
    const lost = { outcome: 'lost', price: null, code: 'RESERVE_NOT_MET', data: {} };
    expect(await outcomes()).toEqual([
      { number: 1, ...lost },
      { number: 2, ...lost },
    ]);
  });

  it('works without any bids', async () => {
    const id = await sales.publish({ endsIn: -0.01 });
    await clock.tick();
    expect(await statusOf(id)).toBe('completed');
    expect(await outcomes()).toEqual([]);
  });

  it('follows at once after "buy now"', async () => {
    const id = await withBids({ buyNowPrice: 800_000 });
    await sales.bid(id, ben, 800_000);
    await clock.tick();
    expect(await statusOf(id)).toBe('completed');
    expect((await outcomes())[0]).toMatchObject({ price: 800_000, code: 'BOUGHT_NOW' });
  });

  it('happens once, even with several clocks', async () => {
    const id = await withBids();
    await sales.moveTimes(id, -60, -0.01);
    const clocks = Array.from({ length: 4 }, () => {
      const other = new ClockService(database, config);
      vi.spyOn(other['logger'], 'log').mockReturnValue();
      return other;
    });
    await Promise.all(clocks.map((one) => one.tick()));
    expect(await clockEvents()).toHaveLength(1);
    expect(await outcomes()).toHaveLength(2);
  });

  it('checks the time again after waiting for a late bid', async () => {
    const id = await withBids();
    await sales.moveTimes(id, -60, -0.01);
    let ticking: Promise<boolean> | undefined;
    await database.transaction(async (tx) => {
      // As if a bid that arrived just in time were still being saved.
      await tx
        .update(auctions)
        .set({ endAt: new Date(Date.now() + 120_000) })
        .where(eq(auctions.id, id));
      ticking = clock.tick();
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    await ticking;
    expect(await statusOf(id)).toBe('open');
    expect(await outcomes()).toEqual([]);
  });

  it('catches up after a long stop, without letting anyone in late', async () => {
    const id = await withBids();
    await database.update(auctions).set({ status: 'scheduled' }).where(eq(auctions.id, id));
    await sales.moveTimes(id, -600, -300);
    expect(await sales.bid(id, ben, 900_000)).toMatchObject(failure(409, 'AUCTION_ENDED'));

    await clock.tick();
    expect(await statusOf(id)).toBe('completed');
    expect((await clockEvents()).map(({ type }) => type)).toEqual(['opened', 'completed']);
    expect((await outcomes())[1]).toMatchObject({ outcome: 'won', price: 520_000 });
  });

  it('goes on when one auction is broken, and reports that one once', async () => {
    const report = vi.spyOn(clock['logger'], 'error').mockReturnValue();
    const broken = await sales.publish({ endsIn: -2 });
    const fine = await sales.publish({ endsIn: -1 });
    await database
      .update(auctions)
      .set({ rules: {} as never })
      .where(eq(auctions.id, broken));
    await clock.tick();
    await clock.tick();
    expect(await statusOf(fine)).toBe('completed');
    expect(await statusOf(broken)).toBe('open');
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('leaves drafts and cancelled auctions alone', async () => {
    const id = await sales.publish();
    await api.send('POST', `/auctions/${id}/cancel`, ann, { reason: 'Sold' });
    await sales.moveTimes(id, -60, -1);
    const draft = await api.send('POST', '/auctions', ann, { title: 'Van' });
    const draftId = (draft.body as { id: string }).id;
    await sales.moveTimes(draftId, -60, -1);
    await clock.tick();
    expect([await statusOf(id), await statusOf(draftId)]).toEqual(['cancelled', 'draft']);
  });

  it('cannot be dodged by cancelling after the end', async () => {
    const id = await withBids();
    await sales.moveTimes(id, -60, -0.01);
    const cancel = () => api.send('POST', `/auctions/${id}/cancel`, ann, { reason: 'Too cheap' });
    expect(await cancel()).toMatchObject(failure(409, 'CANNOT_CANCEL'));
    await clock.tick();
    expect(await cancel()).toMatchObject(failure(409, 'CANNOT_CANCEL'));
    expect((await outcomes())[1]).toMatchObject({ outcome: 'won' });
  });
});

it('runs by itself in the worker, and the emails arrive', async () => {
  const id = await withBids();
  const worker = await NestFactory.createApplicationContext(WorkerModule, { logger: ['error'] });
  try {
    await database
      .update(auctions)
      .set({ endAt: new Date(Date.now() + 1500) })
      .where(eq(auctions.id, id));
    await vi.waitFor(async () => expect(await statusOf(id)).toBe('completed'), {
      timeout: 10_000,
      interval: 100,
    });
    expect(await outcomes()).toHaveLength(2);
    await vi.waitFor(
      async () => {
        const inboxes = await Promise.all(people.map(emailsTo));
        expect(inboxes.map((inbox) => inbox.map(({ subject }) => subject))).toEqual([
          ['Sold: Toyota Corolla'],
          ['Auction ended: Toyota Corolla'],
          ['You won: Toyota Corolla'],
        ]);
      },
      { timeout: 10_000, interval: 200 },
    );
  } finally {
    await worker.close();
  }
});
