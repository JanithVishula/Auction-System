import { amountSchema } from '@auction/contracts';
import { englishOnBid } from './blocks/english/english.js';
import { extendedEnd } from './blocks/extend-on-late-bid/extend-on-late-bid.js';
import type { RuleSet } from './rules.js';
import type { AuctionState, Decision, Effect, NewBid, Rejection } from './types.js';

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

/** Moves the end time after a late bid. If several blocks would, the latest time wins. */
function timingEffects(rules: RuleSet, endsAt: Date, now: Date): Effect[] {
  const latest = rules.timing.reduce((end, block) => extendedEnd(block, end, now), endsAt);
  return latest > endsAt ? [{ type: 'extend', endsAt: latest }] : [];
}

/** Decides whether a bid is accepted. The same input always gives the same answer. */
export function evaluateBid(rules: RuleSet, state: AuctionState, bid: NewBid, now: Date): Decision {
  const rejection = fixedChecks(state, bid, now);
  if (rejection) return { accepted: false, ...rejection };

  const decision = englishOnBid(rules.format, state.bids, bid.amount);
  if (!decision.accepted || decision.effects.some((effect) => effect.type === 'end-now')) {
    return decision;
  }
  return {
    accepted: true,
    effects: [...decision.effects, ...timingEffects(rules, state.endsAt, now)],
  };
}
