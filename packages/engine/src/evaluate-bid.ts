import { amountSchema } from '@auction/contracts';
import { englishOnBid } from './blocks/english/english.js';
import type { RuleSet } from './rules.js';
import type { AuctionState, Decision, NewBid, Rejection } from './types.js';

/** Checks that apply to every auction and cannot be switched off. */
function fixedChecks(state: AuctionState, bid: NewBid, now: Date): Rejection | null {
  if (state.status !== 'open') {
    return { code: 'AUCTION_NOT_OPEN', data: { status: state.status } };
  }
  // Written this way round so that an invalid date refuses the bid.
  if (!(now < state.endsAt)) return { code: 'AUCTION_ENDED', data: { endsAt: state.endsAt } };
  if (bid.bidder.userId === state.organiserId) return { code: 'ORGANISER_CANNOT_BID', data: {} };
  if (bid.bidder.participation !== 'active') return { code: 'NOT_A_PARTICIPANT', data: {} };
  if (!amountSchema.safeParse(bid.amount).success) return { code: 'INVALID_AMOUNT', data: {} };
  return null;
}

/** Decides whether a bid is accepted. The same input always gives the same answer. */
export function evaluateBid(rules: RuleSet, state: AuctionState, bid: NewBid, now: Date): Decision {
  const rejection = fixedChecks(state, bid, now);
  if (rejection) return { accepted: false, ...rejection };
  return englishOnBid(rules.format, state.bids, bid.amount);
}
