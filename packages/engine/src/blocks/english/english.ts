import { z } from 'zod';
import { amountSchema } from '../../amount.js';
import { highestAmount } from '../../bids.js';
import type { Bid, Decision } from '../../types.js';

export const englishSettings = z.strictObject({
  type: z.literal('english'),
  version: z.literal(1),
  startPrice: amountSchema,
  minIncrease: amountSchema,
  /** A bid of exactly this amount wins at once. Null turns "buy now" off. */
  buyNowPrice: amountSchema.nullable(),
});

/** In a draft, the required prices may still be empty. */
export const englishDraftSettings = englishSettings.extend({
  startPrice: amountSchema.nullable(),
  minIncrease: amountSchema.nullable(),
});

export type EnglishSettings = z.infer<typeof englishSettings>;

/** The first bid must reach the start price. Later bids must beat the highest by the increase. */
export function minimumBid(
  settings: Pick<EnglishSettings, 'startPrice' | 'minIncrease' | 'buyNowPrice'>,
  highest: number | null,
): number {
  const minimum = highest === null ? settings.startPrice : highest + settings.minIncrease;
  // Near the "buy now" price a full increase may not fit, but buying must stay possible.
  return settings.buyNowPrice === null ? minimum : Math.min(minimum, settings.buyNowPrice);
}

export function englishOnBid(
  settings: EnglishSettings,
  bids: readonly Bid[],
  amount: number,
): Decision {
  const { buyNowPrice } = settings;
  const minimum = minimumBid(settings, highestAmount(bids));
  if (amount < minimum) return { accepted: false, code: 'BID_TOO_LOW', data: { minimum } };
  if (buyNowPrice !== null && amount > buyNowPrice) {
    return { accepted: false, code: 'BID_ABOVE_BUY_NOW', data: { buyNowPrice } };
  }

  const setPrice = { type: 'set-price', price: amount } as const;
  return {
    accepted: true,
    effects: amount === buyNowPrice ? [setPrice, { type: 'end-now' }] : [setPrice],
  };
}
