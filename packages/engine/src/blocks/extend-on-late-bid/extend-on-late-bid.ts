import { z } from 'zod';

export const extendOnLateBidSettings = z.strictObject({
  type: z.literal('extend-on-late-bid'),
  version: z.literal(1),
  windowSeconds: z
    .int('Enter a whole number of seconds')
    .min(1, 'Use at least 1 second')
    .max(3600, 'Use at most 1 hour'),
});

export type ExtendOnLateBidSettings = z.infer<typeof extendOnLateBidSettings>;

/** After a bid, at least the whole window must remain. Never makes the auction shorter. */
export function extendedEnd(settings: ExtendOnLateBidSettings, endsAt: Date, now: Date): Date {
  const earliestEnd = now.getTime() + settings.windowSeconds * 1000;
  return new Date(Math.max(endsAt.getTime(), earliestEnd));
}
