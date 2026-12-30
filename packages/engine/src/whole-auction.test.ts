import { expect, test } from 'vitest';
import { closeAuction, evaluateBid, type AuctionState, type Bid, type RuleSet } from './index.js';
import { carSale } from './testing/car-sale.js';
import { randomNumbers } from './testing/random.js';

const END = new Date('2027-01-10T12:00:00Z');

/** Plays an auction the way the server will: ask the engine, then apply its effects. */
function startAuction(rules: RuleSet) {
  const bids: Bid[] = [];
  let status: AuctionState['status'] = 'open';
  let endsAt = END;

  return {
    bids,
    endsAt: () => endsAt,
    status: () => status,
    bid(participantId: string, amount: number, now: Date) {
      const state = { status, organiserId: 'seller', endsAt, bids };
      const bidder = { userId: participantId, participation: 'active' } as const;
      const decision = evaluateBid(rules, state, { amount, bidder }, now);
      if (!decision.accepted) return decision;

      bids.push({ participantId, amount });
      for (const effect of decision.effects) {
        if (effect.type === 'extend') endsAt = effect.endsAt;
        if (effect.type === 'end-now') status = 'closed';
      }
      return decision;
    },
  };
}

test('the car sale in docs/REQUIREMENTS.md, section 6.1', () => {
  const rules = carSale();
  const auction = startAuction(rules);
  const early = new Date('2027-01-10T11:00:00Z');

  expect(auction.bid('one', 500_000, early).accepted).toBe(true);
  expect(auction.bid('two', 505_000, early)).toMatchObject({
    code: 'BID_TOO_LOW',
    data: { minimum: 510_000 },
  });
  expect(auction.bid('two', 510_000, early).accepted).toBe(true);
  expect(auction.bid('one', 520_000, new Date('2027-01-10T11:59:30Z')).accepted).toBe(true);
  expect(auction.endsAt()).toEqual(new Date('2027-01-10T12:01:30Z'));
  expect(auction.bid('two', 530_000, new Date('2027-01-10T12:01:30Z'))).toMatchObject({
    code: 'AUCTION_ENDED',
  });

  expect(closeAuction(rules, auction.bids)).toEqual([
    { participantId: 'one', outcome: 'won', price: 520_000, code: 'HIGHEST_BID' },
    { participantId: 'two', outcome: 'lost', code: 'OUTBID', data: { winningBid: 520_000 } },
  ]);
});

test('random auctions always give a correct result', () => {
  const seen = { HIGHEST_BID: 0, BOUGHT_NOW: 0, RESERVE_NOT_MET: 0, extended: 0 };

  for (let seed = 1; seed <= 500; seed++) {
    const random = randomNumbers(seed);
    const rules = carSale({
      format: {
        startPrice: 100,
        minIncrease: 1 + random(20),
        buyNowPrice: random(2) ? 400 + random(400) : null,
      },
      winners: { reserve: random(2) ? 101 + random(299) : null },
    });
    const auction = startAuction(rules);
    let now = END.getTime() - 600_000;

    const turns = random(40);
    for (let turn = 0; turn < turns; turn++) {
      now += random(40_000);
      const highest = auction.bids.at(-1)?.amount ?? 80;
      auction.bid(`p${random(5)}`, highest + random(50), new Date(now));
    }

    const { bids } = auction;
    const results = closeAuction(rules, bids);
    const winners = results.filter((result) => result.outcome === 'won');
    const best = bids.at(-1);
    const sold = best !== undefined && best.amount >= (rules.winners.reserve ?? 0);
    const message = `seed ${seed}`;

    // One result each, and only the last accepted bid can win.
    expect(new Set(results.map((result) => result.participantId)), message).toEqual(
      new Set(bids.map((bid) => bid.participantId)),
    );
    expect(results.length, message).toBe(new Set(bids.map((bid) => bid.participantId)).size);
    expect(winners, message).toEqual(
      sold
        ? [expect.objectContaining({ participantId: best.participantId, price: best.amount })]
        : [],
    );
    // Only buying now closes the auction early.
    expect(auction.status() === 'closed', message).toBe(winners[0]?.code === 'BOUGHT_NOW');
    expect(auction.endsAt() >= END, message).toBe(true);

    if (winners[0]) seen[winners[0].code]++;
    else seen.RESERVE_NOT_MET++;
    if (auction.endsAt() > END) seen.extended++;
  }

  // Makes sure the random auctions really covered every kind of ending.
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(10);
});
