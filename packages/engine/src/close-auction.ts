import { reserveMet } from './blocks/highest-bid/highest-bid.js';
import { highestAmount } from './bids.js';
import type { RuleSet } from './rules.js';
import type { Bid, Result } from './types.js';

/**
 * Decides the result of everyone who has a bid. The caller first makes sure the auction has ended.
 * Two highest bids are never equal, because every accepted bid must beat the one before it.
 */
export function closeAuction(rules: RuleSet, bids: readonly Bid[]): Result[] {
  const participantIds = [...new Set(bids.map((bid) => bid.participantId))];
  const price = highestAmount(bids);

  if (price === null || !reserveMet(rules.winners, price)) {
    return participantIds.map((participantId) => ({
      participantId,
      outcome: 'lost',
      code: 'RESERVE_NOT_MET',
    }));
  }

  const winnerId = bids.find((bid) => bid.amount === price)?.participantId;
  const winningCode = price === rules.format.buyNowPrice ? 'BOUGHT_NOW' : 'HIGHEST_BID';
  return participantIds.map((participantId) =>
    participantId === winnerId
      ? { participantId, outcome: 'won', price, code: winningCode }
      : { participantId, outcome: 'lost', code: 'OUTBID', data: { winningBid: price } },
  );
}
