import {
  bidHistorySchema,
  bidSchema,
  ownAuctionSchema,
  participationSchema,
  publicAuctionSchema,
} from '@auction/contracts';
import { englishTemplate } from '@auction/engine';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auctions, auditEvents, bids, participants, users } from '../database/schema.js';
import { REDIS } from '../infrastructure/tokens.js';
import { failure, startTestApi, type TestApi } from '../testing/test-api.js';
import { BID_LIMIT, HISTORY_SIZE } from './bidding.service.js';

let api: TestApi;
let database: TestApi['database'];
let send: TestApi['send'];
let ann: string;
let ben: string;
let cat: string;

beforeAll(async () => {
  api = await startTestApi();
  ({ database, send } = api);
  [ann, ben, cat] = await Promise.all([
    api.signedIn('ann@example.com'),
    api.signedIn('ben@example.com'),
    api.signedIn('cat@example.com'),
  ]);
});
afterAll(() => api.close());
beforeEach(async () => {
  await api.clearAuctions();
  await api.app.get<Redis>(REDIS).flushdb();
});

const MINUTE = 60_000;
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * MINUTE);

interface Options {
  buyNowPrice?: number;
  reserve?: number;
  startsIn?: number;
  endsIn?: number;
}

/** Ann publishes a car from $5,000, with steps of $100. */
async function publish({ buyNowPrice, reserve, startsIn = -60, endsIn = 60 }: Options = {}) {
  const template = englishTemplate();
  const rules = {
    ...template,
    format: {
      ...template.format,
      startPrice: 500_000,
      minIncrease: 10_000,
      buyNowPrice: buyNowPrice ?? null,
    },
    winners: { ...template.winners, reserve: reserve ?? null },
  };
  const draft = await send('POST', '/auctions', ann, { title: 'Toyota Corolla' });
  const { id } = ownAuctionSchema.parse(draft.body);
  await send('PATCH', `/auctions/${id}`, ann, { endAt: inMinutes(600), rules });
  expect((await send('POST', `/auctions/${id}/publish`, ann)).status).toBe(200);
  await moveTimes(id, startsIn, endsIn);
  return id;
}

const moveTimes = (id: string, startsIn: number, endsIn: number) =>
  database
    .update(auctions)
    .set({ startAt: inMinutes(startsIn), endAt: inMinutes(endsIn) })
    .where(eq(auctions.id, id));

const join = (id: string, cookie: string) => send('POST', `/auctions/${id}/join`, cookie);

const bid = (id: string, cookie: string, amount: number, requestId = crypto.randomUUID()) =>
  send('POST', `/auctions/${id}/bids`, cookie, { amount, requestId });

const view = async (id: string) =>
  publicAuctionSchema.parse((await send('GET', `/auctions/${id}`)).body);

const history = async (id: string) =>
  bidHistorySchema.parse((await send('GET', `/auctions/${id}/bids`)).body);

const events = async (type: string) =>
  database.select().from(auditEvents).where(eq(auditEvents.type, type)).orderBy(auditEvents.id);

describe('joining', () => {
  it('gives each person a number instead of their name', async () => {
    const id = await publish();
    const before = await send('GET', `/auctions/${id}/participation`, ben);
    expect(before.body).toEqual({ isOrganiser: false, alias: null });

    expect(await join(id, ben)).toMatchObject({ status: 200, body: { alias: 'Bidder 1' } });
    expect((await join(id, cat)).body).toMatchObject({ alias: 'Bidder 2' });
    const after = await send('GET', `/auctions/${id}/participation`, ben);
    expect(participationSchema.parse(after.body).alias).toBe('Bidder 1');
    expect((await events('joined')).map(({ data }) => data)).toEqual([
      { bidder: 'Bidder 1' },
      { bidder: 'Bidder 2' },
    ]);
  });

  it('happens once, even when asked several times at the same moment', async () => {
    const id = await publish();
    const replies = await Promise.all([ben, cat, ben, cat, ben].map((who) => join(id, who)));
    expect(replies.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    const rows = await database.select().from(participants).orderBy(participants.number);
    expect(rows.map(({ number }) => number)).toEqual([1, 2]);
  });

  it('is possible before bidding opens, but not after it ends', async () => {
    const id = await publish({ startsIn: 10 });
    expect((await join(id, ben)).status).toBe(200);
    await moveTimes(id, -60, -1);
    expect(await join(id, cat)).toMatchObject(failure(409, 'AUCTION_ENDED'));
    // Asking again is harmless for someone who is already in.
    expect((await join(id, ben)).body).toMatchObject({ alias: 'Bidder 1' });
  });

  it('is refused for the organiser and without a confirmed email address', async () => {
    const id = await publish();
    expect(await join(id, ann)).toMatchObject(failure(403, 'ORGANISER_CANNOT_BID'));
    expect((await send('GET', `/auctions/${id}/participation`, ann)).body).toEqual({
      isOrganiser: true,
      alias: null,
    });
    const eve = await api.signedIn('eve@example.com', false);
    expect(await join(id, eve)).toMatchObject(failure(403, 'EMAIL_NOT_CONFIRMED'));
    expect(await database.select().from(participants)).toEqual([]);
  });
});

describe('bidding', () => {
  it('raises the price and shows the history without names', async () => {
    const id = await publish({ reserve: 515_000 });
    await join(id, ben);
    await join(id, cat);
    expect(await view(id)).toMatchObject({ currentPrice: null, minimumBid: 500_000 });

    const first = await bid(id, ben, 500_000);
    expect(first.status).toBe(201);
    expect(bidSchema.parse(first.body)).toMatchObject({
      seq: 1,
      bidder: 'Bidder 1',
      amount: 500_000,
    });
    expect(await view(id)).toMatchObject({
      currentPrice: 500_000,
      minimumBid: 510_000,
      reserveMet: false,
    });
    expect((await bid(id, cat, 520_000)).status).toBe(201);
    expect(await view(id)).toMatchObject({ currentPrice: 520_000, reserveMet: true });
    const listing = await send('GET', '/auctions');
    expect(listing.body).toMatchObject({ auctions: [{ currentPrice: 520_000 }] });

    const reply = await send('GET', `/auctions/${id}/bids`);
    expect(reply.body).toEqual(bidHistorySchema.strict().parse(reply.body));
    const { bids: shown, total } = await history(id);
    expect(total).toBe(2);
    expect(shown.map(({ bidder, amount }) => [bidder, amount])).toEqual([
      ['Bidder 2', 520_000],
      ['Bidder 1', 500_000],
    ]);
    expect(JSON.stringify(reply.body)).not.toContain('Someone');
  });

  it('says exactly why a bid is too low, and records the try', async () => {
    const id = await publish();
    await join(id, ben);
    await bid(id, ben, 500_000);
    expect(await bid(id, ben, 509_999)).toMatchObject({
      status: 409,
      body: {
        code: 'BID_TOO_LOW',
        message: 'The minimum bid is now $5,100.00',
        data: { minimum: 510_000 },
      },
    });
    expect((await history(id)).total).toBe(1);
    expect(await events('bidRejected')).toMatchObject([
      { data: { amount: 509_999, code: 'BID_TOO_LOW', data: { minimum: 510_000 } } },
    ]);
    expect(await events('bidAccepted')).toHaveLength(1);
  });

  it('is only for people who joined, and never for the organiser', async () => {
    const id = await publish();
    expect(await bid(id, ben, 500_000)).toMatchObject(failure(403, 'NOT_A_PARTICIPANT'));
    expect(await bid(id, ann, 500_000)).toMatchObject(failure(403, 'ORGANISER_CANNOT_BID'));
    // Joining one auction does not open another.
    await join(await publish(), ben);
    expect(await bid(id, ben, 500_000)).toMatchObject(failure(403, 'NOT_A_PARTICIPANT'));
    expect(await database.select().from(bids)).toEqual([]);
  });

  it('follows the start and end times, whatever the status says', async () => {
    const id = await publish();
    await join(id, ben);
    await database.update(auctions).set({ status: 'scheduled' }).where(eq(auctions.id, id));

    await moveTimes(id, 10, 60);
    expect(await bid(id, ben, 500_000)).toMatchObject(failure(409, 'AUCTION_NOT_OPEN'));
    await moveTimes(id, -10, 60);
    expect((await bid(id, ben, 500_000)).status).toBe(201);
    await moveTimes(id, -10, -0.001);
    expect(await bid(id, ben, 600_000)).toMatchObject(failure(409, 'AUCTION_ENDED'));
    expect((await history(id)).total).toBe(1);
  });

  it('is refused if the auction ends while the bid waits its turn', async () => {
    const id = await publish();
    await join(id, ben);
    let waiting: ReturnType<typeof bid> | undefined;
    await database.transaction(async (tx) => {
      await tx.execute(sql`select 1 from auctions where id = ${id} for update`);
      await tx
        .update(auctions)
        .set({ endAt: new Date(Date.now() + 700) })
        .where(eq(auctions.id, id));
      waiting = bid(id, ben, 500_000);
      await new Promise((resolve) => setTimeout(resolve, 1200));
    });
    expect(await waiting).toMatchObject(failure(409, 'AUCTION_ENDED'));
  });

  it('stops when the auction is cancelled', async () => {
    const id = await publish();
    await join(id, ben);
    await send('POST', `/auctions/${id}/cancel`, ann, { reason: 'Sold' });
    expect(await bid(id, ben, 500_000)).toMatchObject(failure(409, 'AUCTION_NOT_OPEN'));
    expect(await join(id, cat)).toMatchObject(failure(409, 'AUCTION_ENDED'));
  });

  it('extends the auction after a late bid only', async () => {
    const id = await publish({ endsIn: 60 });
    await join(id, ben);
    const { endAt } = await view(id);
    await bid(id, ben, 500_000);
    expect((await view(id)).endAt).toBe(endAt);

    await moveTimes(id, -60, 0.5);
    const { body } = await bid(id, ben, 510_000);
    const placedAt = Date.parse(bidSchema.parse(body).placedAt);
    expect(Date.parse((await view(id)).endAt) - placedAt).toBe(2 * MINUTE);
  });

  it('ends at once at the "buy now" price', async () => {
    const id = await publish({ buyNowPrice: 800_000 });
    await join(id, ben);
    expect(await bid(id, ben, 800_001)).toMatchObject(failure(409, 'BID_ABOVE_BUY_NOW'));
    expect((await bid(id, ben, 800_000)).status).toBe(201);
    expect(await view(id)).toMatchObject({ phase: 'ended', currentPrice: 800_000 });
    expect(await bid(id, ben, 800_000)).toMatchObject(failure(409, 'AUCTION_ENDED'));
  });

  it('places a repeated request once', async () => {
    const id = await publish();
    await join(id, ben);
    const requestId = crypto.randomUUID();
    const replies = await Promise.all(
      Array.from({ length: 5 }, () => bid(id, ben, 500_000, requestId)),
    );
    expect(replies.map(({ status }) => status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(replies.map(({ body }) => JSON.stringify(body))).size).toBe(1);
    expect((await history(id)).total).toBe(1);

    expect(await bid(id, ben, 600_000, requestId)).toMatchObject(
      failure(409, 'REQUEST_ALREADY_USED'),
    );
    // A retry still gets its answer after the auction has ended.
    await moveTimes(id, -60, -1);
    expect((await bid(id, ben, 500_000, requestId)).body).toEqual(replies[0]?.body);
  });

  it('lets only one of several equal bids win at the same moment', async () => {
    const id = await publish();
    await join(id, ben);
    await join(id, cat);
    const replies = await Promise.all(
      Array.from({ length: 20 }, (_, i) => bid(id, i % 2 ? ben : cat, 500_000)),
    );
    expect(replies.filter(({ status }) => status === 201)).toHaveLength(1);
    expect(replies.filter(({ status }) => status === 409)).toHaveLength(19);
    expect((await history(id)).total).toBe(1);
    expect((await view(id)).currentPrice).toBe(500_000);
  });

  it('refuses amounts and requests that make no sense', async () => {
    const id = await publish();
    await join(id, ben);
    const requestId = crypto.randomUUID();
    for (const body of [
      { amount: 500_000 },
      { amount: '500000', requestId },
      { amount: 500_000.5, requestId },
      { amount: -1, requestId },
      { amount: 2e12, requestId },
      { amount: 500_000, requestId: 'x' },
      { amount: 500_000, requestId, placedAt: '2020-01-01T00:00:00Z' },
    ]) {
      const reply = await send('POST', `/auctions/${id}/bids`, ben, body);
      expect(reply).toMatchObject(failure(400, 'INVALID_INPUT'));
    }
  });

  it('handles the largest amount', async () => {
    const id = await publish();
    await join(id, ben);
    expect((await bid(id, ben, 1_000_000_000_000)).status).toBe(201);
    expect((await view(id)).currentPrice).toBe(1_000_000_000_000);
  });

  it('is limited for each person', async () => {
    const id = await publish();
    await join(id, ben);
    await join(id, cat);
    for (let i = 0; i < BID_LIMIT.max; i++) await bid(id, ben, 1);
    expect(await bid(id, ben, 500_000)).toMatchObject(failure(429, 'TOO_MANY_REQUESTS'));
    expect((await bid(id, cat, 500_000)).status).toBe(201);
  });

  it('lists the newest bids of a long history, and counts all', async () => {
    const id = await publish();
    await join(id, ben);
    await bid(id, ben, 500_000);
    const [row] = await database.select().from(bids);
    if (!row) throw new Error('No bid');
    const more = Array.from({ length: HISTORY_SIZE }, (_, i) => ({
      ...row,
      id: undefined,
      seq: i + 2,
      requestId: crypto.randomUUID(),
    }));
    await database.insert(bids).values(more);
    const found = await history(id);
    expect([found.total, found.bids.length, found.bids[0]?.seq]).toEqual([101, 100, 101]);
  });
});

it('keeps bids that cannot be changed or deleted', async () => {
  const id = await publish();
  await join(id, ben);
  await bid(id, ben, 500_000);
  const refused = { cause: { message: 'Bids cannot be changed or deleted' } };
  await expect(database.update(bids).set({ amount: 1 })).rejects.toMatchObject(refused);
  await expect(database.delete(bids)).rejects.toMatchObject(refused);
});

describe('access', () => {
  it('treats drafts like auctions that do not exist', async () => {
    const draft = await send('POST', '/auctions', ann, { title: 'Car' });
    const { id } = ownAuctionSchema.parse(draft.body);
    for (const target of [id, crypto.randomUUID(), 'nonsense']) {
      for (const who of [ann, ben]) {
        const replies = [
          await join(target, who),
          await bid(target, who, 500_000),
          await send('GET', `/auctions/${target}/bids`, who),
          await send('GET', `/auctions/${target}/participation`, who),
        ];
        for (const reply of replies) expect(reply).toMatchObject(failure(404, 'NOT_FOUND'));
      }
    }
  });

  it('needs a signed-in user who is not suspended', async () => {
    const id = await publish();
    const sam = await api.signedIn('sam@example.com');
    await join(id, sam);
    await database
      .update(users)
      .set({ suspendedAt: new Date() })
      .where(eq(users.email, 'sam@example.com'));
    for (const [who, expected] of [
      ['', failure(401, 'SIGN_IN_REQUIRED')],
      [sam, failure(403, 'SUSPENDED')],
    ] as const) {
      expect(await join(id, who)).toMatchObject(expected);
      expect(await bid(id, who, 500_000)).toMatchObject(expected);
      expect(await send('GET', `/auctions/${id}/participation`, who)).toMatchObject(expected);
    }
  });
});
