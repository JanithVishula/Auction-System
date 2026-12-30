import { amountSchema } from '@auction/engine';
import { z } from 'zod';
import { timeSchema } from './auction.js';

/** Response of GET /api/auctions/:id/participation and POST /api/auctions/:id/join. */
export const participationSchema = z.object({
  isOrganiser: z.boolean(),
  /** The name other people see, such as "Bidder 7". Null means that this user has not joined. */
  alias: z.string().nullable(),
});

export type Participation = z.infer<typeof participationSchema>;

/** Body of POST /api/auctions/:id/bids. */
export const placeBidSchema = z.strictObject({
  amount: amountSchema,
  /** Chosen by the browser for each confirmed bid, and sent again when it retries. */
  requestId: z.uuid('Send a request ID'),
});

export type PlaceBid = z.infer<typeof placeBidSchema>;

/** An accepted bid, as anyone may see it. */
export const bidSchema = z.object({
  /** 1 for the first bid in the auction, then 2, and so on. */
  seq: z.number(),
  bidder: z.string(),
  amount: z.number(),
  placedAt: timeSchema,
});

export type Bid = z.infer<typeof bidSchema>;

/** Response of GET /api/auctions/:id/bids. */
export const bidHistorySchema = z.object({
  /** The newest bids, newest first. */
  bids: z.array(bidSchema),
  /** Every bid, including older ones that are not listed. */
  total: z.number(),
});

export type BidHistory = z.infer<typeof bidHistorySchema>;
