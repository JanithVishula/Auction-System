import type { Bid } from './types.js';

/** The highest amount so far, or null if there are no bids. */
export function highestAmount(bids: readonly Bid[]): number | null {
  if (bids.length === 0) return null;
  return bids.reduce((highest, bid) => Math.max(highest, bid.amount), 0);
}
