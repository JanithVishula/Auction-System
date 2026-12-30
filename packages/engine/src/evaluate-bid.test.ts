import { describe, expect, test } from 'vitest';
import { evaluateBid } from './evaluate-bid.js';
import type { RuleSet } from './rules.js';
import { carSale } from './testing/car-sale.js';
import type { AuctionState, AuctionStatus, Bid, NewBid } from './types.js';

const rules = carSale();

const endsAt = new Date('2027-01-10T12:00:00Z');
const beforeEnd = new Date('2027-01-10T11:00:00Z');

const auction = (changes: Partial<AuctionState> = {}): AuctionState => ({
  status: 'open',
  organiserId: 'seller',
  endsAt,
  bids: [],
  ...changes,
});

const bidOf = (amount: number, bidder: Partial<NewBid['bidder']> = {}): NewBid => ({
  amount,
  bidder: { userId: 'buyer', participation: 'active', ...bidder },
});

const accepted = (price: number) => ({ accepted: true, effects: [{ type: 'set-price', price }] });
const tooLow = (minimum: number) => ({
  accepted: false,
  code: 'BID_TOO_LOW',
  data: { minimum },
});

describe('price', () => {
  const firstBid: Bid = { participantId: 'one', amount: 500_000 };

  test('the first bid must reach the start price', () => {
    expect(evaluateBid(rules, auction(), bidOf(499_999), beforeEnd)).toEqual(tooLow(500_000));
    expect(evaluateBid(rules, auction(), bidOf(500_000), beforeEnd)).toEqual(accepted(500_000));
  });

  test('later bids must add the minimum increase', () => {
    const state = auction({ bids: [firstBid] });
    expect(evaluateBid(rules, state, bidOf(505_000), beforeEnd)).toEqual(tooLow(510_000));
    expect(evaluateBid(rules, state, bidOf(509_999), beforeEnd)).toEqual(tooLow(510_000));
    expect(evaluateBid(rules, state, bidOf(510_000), beforeEnd)).toEqual(accepted(510_000));
    expect(evaluateBid(rules, state, bidOf(800_000), beforeEnd)).toEqual(accepted(800_000));
  });

  test('the highest bid counts, whatever order the bids are in', () => {
    const state = auction({ bids: [{ participantId: 'two', amount: 700_000 }, firstBid] });
    expect(evaluateBid(rules, state, bidOf(709_999), beforeEnd)).toEqual(tooLow(710_000));
  });
});

describe('buy now', () => {
  const buyNow = carSale({ format: { buyNowPrice: 800_000 } });
  const bought = {
    accepted: true,
    effects: [{ type: 'set-price', price: 800_000 }, { type: 'end-now' }],
  };
  const near = auction({ bids: [{ participantId: 'one', amount: 795_000 }] });

  test('a bid of the "buy now" price ends the auction', () => {
    expect(evaluateBid(buyNow, auction(), bidOf(800_000), beforeEnd)).toEqual(bought);
  });

  test('a lower bid is an ordinary bid', () => {
    expect(evaluateBid(buyNow, auction(), bidOf(799_999), beforeEnd)).toEqual(accepted(799_999));
  });

  test('nobody can pay more than the "buy now" price by mistake', () => {
    expect(evaluateBid(buyNow, auction(), bidOf(800_001), beforeEnd)).toEqual({
      accepted: false,
      code: 'BID_ABOVE_BUY_NOW',
      data: { buyNowPrice: 800_000 },
    });
  });

  test('buying stays possible when a full increase no longer fits', () => {
    expect(evaluateBid(buyNow, near, bidOf(799_999), beforeEnd)).toEqual(tooLow(800_000));
    expect(evaluateBid(buyNow, near, bidOf(800_000), beforeEnd)).toEqual(bought);
  });

  test('buying in the last seconds ends the auction instead of extending it', () => {
    const lastSecond = new Date(endsAt.getTime() - 1000);
    expect(evaluateBid(buyNow, auction(), bidOf(800_000), lastSecond)).toEqual(bought);
  });
});

describe('late bids', () => {
  const secondsBeforeEnd = (seconds: number) => new Date(endsAt.getTime() - seconds * 1000);
  const extendedTo = (time: string) => ({
    accepted: true,
    effects: [
      { type: 'set-price', price: 500_000 },
      { type: 'extend', endsAt: new Date(time) },
    ],
  });
  const bidAt = (now: Date, timing = rules.timing) =>
    evaluateBid({ ...rules, timing }, auction(), bidOf(500_000), now);

  test('a bid 30 seconds before the end leaves 2 minutes', () => {
    expect(bidAt(secondsBeforeEnd(30))).toEqual(extendedTo('2027-01-10T12:01:30Z'));
  });

  test('the end moves only when less than 2 minutes remain', () => {
    expect(bidAt(secondsBeforeEnd(121))).toEqual(accepted(500_000));
    expect(bidAt(secondsBeforeEnd(120))).toEqual(accepted(500_000));
    expect(bidAt(secondsBeforeEnd(119))).toEqual(extendedTo('2027-01-10T12:00:01Z'));
  });

  test('a refused bid does not move the end', () => {
    expect(evaluateBid(rules, auction(), bidOf(1), secondsBeforeEnd(30))).toEqual(tooLow(500_000));
  });

  test('the organiser can turn it off', () => {
    expect(bidAt(secondsBeforeEnd(1), [])).toEqual(accepted(500_000));
  });

  test('the latest time wins, whatever the order', () => {
    const block = (windowSeconds: number) =>
      ({ type: 'extend-on-late-bid', version: 1, windowSeconds }) as const;
    const expected = extendedTo('2027-01-10T12:04:30Z');
    expect(bidAt(secondsBeforeEnd(30), [block(60), block(300)])).toEqual(expected);
    expect(bidAt(secondsBeforeEnd(30), [block(300), block(60)])).toEqual(expected);
  });
});

describe('closing time', () => {
  const at = (now: Date) => evaluateBid({ ...rules, timing: [] }, auction(), bidOf(500_000), now);
  const ended = { accepted: false, code: 'AUCTION_ENDED', data: { endsAt } };

  test('accepts a bid one millisecond before the end', () => {
    expect(at(new Date(endsAt.getTime() - 1))).toEqual(accepted(500_000));
  });

  test('refuses bids at the end time and later, even if the auction is still marked open', () => {
    expect(at(endsAt)).toEqual(ended);
    expect(at(new Date(endsAt.getTime() + 1))).toEqual(ended);
  });

  test('refuses the bid if the time is invalid', () => {
    expect(at(new Date('not a date'))).toEqual(ended);
  });
});

describe('fixed checks', () => {
  test.each<AuctionStatus>(['draft', 'scheduled', 'closed', 'completed', 'cancelled'])(
    'refuses bids when the auction is %s',
    (status) => {
      expect(evaluateBid(rules, auction({ status }), bidOf(500_000), beforeEnd)).toEqual({
        accepted: false,
        code: 'AUCTION_NOT_OPEN',
        data: { status },
      });
    },
  );

  test('the organiser can never bid, even after joining', () => {
    const bid = bidOf(500_000, { userId: 'seller' });
    expect(evaluateBid(rules, auction(), bid, beforeEnd)).toMatchObject({
      code: 'ORGANISER_CANNOT_BID',
    });
  });

  test.each(['none', 'removed'] as const)('refuses a bidder whose participation is %s', (value) => {
    const bid = bidOf(500_000, { participation: value });
    expect(evaluateBid(rules, auction(), bid, beforeEnd)).toMatchObject({
      code: 'NOT_A_PARTICIPANT',
    });
  });

  test.each([0, -500_000, 500_000.5, NaN, Infinity, 1_000_000_000_001])(
    'refuses %s as an amount',
    (amount) => {
      expect(evaluateBid(rules, auction(), bidOf(amount), beforeEnd)).toMatchObject({
        code: 'INVALID_AMOUNT',
      });
    },
  );
});

// Small repeatable generator, so a failure can be reproduced from its seed.
function randomNumbers(seed: number) {
  let value = seed;
  return (max: number) => {
    value = (value * 48_271) % 2_147_483_647;
    return value % max;
  };
}

test('random bids never break the price rules', () => {
  let acceptedCount = 0;
  let refusedCount = 0;

  for (let seed = 1; seed <= 200; seed++) {
    const random = randomNumbers(seed);
    const startPrice = 1 + random(1000);
    const minIncrease = 1 + random(50);
    const randomRules: RuleSet = {
      ...rules,
      format: { ...rules.format, startPrice, minIncrease },
    };
    const bids: Bid[] = [];

    for (let turn = 0; turn < 50; turn++) {
      const previous = bids.at(-1)?.amount;
      const lowestAllowed = previous === undefined ? startPrice : previous + minIncrease;
      const amount = Math.max(1, lowestAllowed - 50 + random(100));
      const state = auction({ bids });
      const decision = evaluateBid(randomRules, state, bidOf(amount), beforeEnd);

      expect(evaluateBid(randomRules, state, bidOf(amount), beforeEnd)).toEqual(decision);
      expect(decision, `seed ${seed}, turn ${turn}`).toEqual(
        amount >= lowestAllowed ? accepted(amount) : tooLow(lowestAllowed),
      );

      if (decision.accepted) {
        acceptedCount++;
        bids.push({ participantId: `p${random(5)}`, amount });
      } else {
        refusedCount++;
      }
    }
  }

  expect(acceptedCount).toBeGreaterThan(1000);
  expect(refusedCount).toBeGreaterThan(1000);
});
