import { z } from 'zod';

export const resultSchema = z.object({
  bidder: z.string(),
  outcome: z.enum(['won', 'lost']),
  /** The rule that decided it. */
  code: z.enum(['HIGHEST_BID', 'BOUGHT_NOW', 'OUTBID', 'RESERVE_NOT_MET']),
});

/** Response of GET /api/auctions/:id/results. */
export const auctionResultsSchema = z.object({
  /** False until the auction has been closed, which takes about a second after its end. */
  final: z.boolean(),
  /** What the winner pays. Null means that nobody won. */
  winningBid: z.number().nullable(),
  /** Everyone with a bid for the organiser, and only their own result for a bidder. */
  results: z.array(resultSchema),
  /** The winner for the organiser, the organiser for the winner, and nobody for others. */
  contact: z.object({ name: z.string(), email: z.string() }).nullable(),
});

export type AuctionResults = z.infer<typeof auctionResultsSchema>;
