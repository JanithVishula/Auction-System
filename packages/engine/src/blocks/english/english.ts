import { amountSchema } from '@auction/contracts';
import { z } from 'zod';
import type { Bid, Decision } from '../../types.js';

export const englishSettings = z.strictObject({
  type: z.literal('english'),
  version: z.literal(1),
  startPrice: amountSchema,
  minIncrease: amountSchema,
});

export type EnglishSettings = z.infer<typeof englishSettings>;

/** The first bid must reach the start price. Later bids must beat the highest by the increase. */
function minimumBid(settings: EnglishSettings, bids: readonly Bid[]): number {
  if (bids.length === 0) return settings.startPrice;
  const highest = bids.reduce((max, bid) => Math.max(max, bid.amount), 0);
  return highest + settings.minIncrease;
}

export function englishOnBid(
  settings: EnglishSettings,
  bids: readonly Bid[],
  amount: number,
): Decision {
  const minimum = minimumBid(settings, bids);
  if (amount < minimum) return { accepted: false, code: 'BID_TOO_LOW', data: { minimum } };
  return { accepted: true, effects: [{ type: 'set-price', price: amount }] };
}
