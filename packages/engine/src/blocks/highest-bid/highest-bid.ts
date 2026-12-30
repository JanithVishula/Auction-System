import { z } from 'zod';
import { amountSchema } from '../../amount.js';

export const highestBidSettings = z.strictObject({
  type: z.literal('highest-bid'),
  version: z.literal(1),
  /** The lowest price the organiser will accept. Secret: never send it to participants. */
  reserve: amountSchema.nullable(),
});

export type HighestBidSettings = z.infer<typeof highestBidSettings>;

/** Whether the item would be sold now. True if there is a bid and no reserve. */
export function reserveMet(
  settings: Pick<HighestBidSettings, 'reserve'>,
  highest: number | null,
): boolean {
  return highest !== null && highest >= (settings.reserve ?? 0);
}
