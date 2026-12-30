import { amountSchema } from '@auction/contracts';
import { z } from 'zod';
import { highestAmount } from '../../bids.js';
import type { Bid } from '../../types.js';

export const highestBidSettings = z.strictObject({
  type: z.literal('highest-bid'),
  version: z.literal(1),
  /** The lowest price the organiser will accept. Secret: never send it to participants. */
  reserve: amountSchema.nullable(),
});

export type HighestBidSettings = z.infer<typeof highestBidSettings>;

/** Whether the item would be sold at the current price. True if there is a bid and no reserve. */
export function reserveMet(settings: HighestBidSettings, bids: readonly Bid[]): boolean {
  const highest = highestAmount(bids);
  return highest !== null && highest >= (settings.reserve ?? 0);
}
