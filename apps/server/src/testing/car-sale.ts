import { ownAuctionSchema, publicAuctionSchema } from '@auction/contracts';
import { englishTemplate } from '@auction/engine';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { auctions } from '../database/schema.js';
import type { TestApi } from './test-api.js';

export const MINUTE = 60_000;
export const inMinutes = (minutes: number) => new Date(Date.now() + minutes * MINUTE);

interface Options {
  buyNowPrice?: number;
  reserve?: number;
  startsIn?: number;
  endsIn?: number;
}

/** What tests need to sell a car through the API. Times are in minutes from now. */
export function carSales({ database, send }: TestApi, organiser: string) {
  const moveTimes = (id: string, startsIn: number, endsIn: number) =>
    database
      .update(auctions)
      .set({ startAt: inMinutes(startsIn), endAt: inMinutes(endsIn) })
      .where(eq(auctions.id, id));

  /** Publishes a car from $5,000, with steps of $100. */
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
    const draft = await send('POST', '/auctions', organiser, { title: 'Toyota Corolla' });
    const { id } = ownAuctionSchema.parse(draft.body);
    const settings = { startAt: inMinutes(500), endAt: inMinutes(600), rules };
    await send('PATCH', `/auctions/${id}`, organiser, settings);
    expect((await send('POST', `/auctions/${id}/publish`, organiser)).status).toBe(200);
    await moveTimes(id, startsIn, endsIn);
    if (startsIn <= 0) {
      await database.update(auctions).set({ status: 'open' }).where(eq(auctions.id, id));
    }
    return id;
  }

  return {
    publish,
    moveTimes,
    join: (id: string, cookie: string) => send('POST', `/auctions/${id}/join`, cookie),
    bid: (id: string, cookie: string, amount: number, requestId: string = crypto.randomUUID()) =>
      send('POST', `/auctions/${id}/bids`, cookie, { amount, requestId }),
    view: async (id: string) =>
      publicAuctionSchema.parse((await send('GET', `/auctions/${id}`)).body),
  };
}
