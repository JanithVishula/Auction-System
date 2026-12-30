import { expect, test } from 'vitest';
import { closeAuction } from './close-auction.js';
import { carSale } from './testing/car-sale.js';
import type { Bid } from './types.js';

const rules = carSale();
const bids: Bid[] = [
  { participantId: 'one', amount: 500_000 },
  { participantId: 'two', amount: 510_000 },
  { participantId: 'one', amount: 520_000 },
  { participantId: 'three', amount: 530_000 },
];
const outbid = (participantId: string, winningBid: number) => ({
  participantId,
  outcome: 'lost',
  code: 'OUTBID',
  data: { winningBid },
});

test('the highest bid wins, and everyone gets one result', () => {
  expect(closeAuction(rules, bids)).toEqual([
    outbid('one', 530_000),
    outbid('two', 530_000),
    { participantId: 'three', outcome: 'won', price: 530_000, code: 'HIGHEST_BID' },
  ]);
});

test('someone who was outbid can still win with a later bid', () => {
  expect(closeAuction(rules, bids.slice(0, 3))).toEqual([
    { participantId: 'one', outcome: 'won', price: 520_000, code: 'HIGHEST_BID' },
    outbid('two', 520_000),
  ]);
});

test('without bids there are no results', () => {
  expect(closeAuction(rules, [])).toEqual([]);
  expect(closeAuction(carSale({ winners: { reserve: 600_000 } }), [])).toEqual([]);
});

test('nobody wins below the reserve, and the results do not reveal it', () => {
  const lost = { outcome: 'lost', code: 'RESERVE_NOT_MET' };
  expect(closeAuction(carSale({ winners: { reserve: 530_001 } }), bids)).toStrictEqual([
    { participantId: 'one', ...lost },
    { participantId: 'two', ...lost },
    { participantId: 'three', ...lost },
  ]);
});

test('a bid of exactly the reserve wins', () => {
  const results = closeAuction(carSale({ winners: { reserve: 530_000 } }), bids);
  expect(results).toContainEqual(expect.objectContaining({ outcome: 'won', price: 530_000 }));
});

test('buying now is named as the reason', () => {
  const buyNow = carSale({ format: { buyNowPrice: 800_000 } });
  const results = closeAuction(buyNow, [...bids, { participantId: 'two', amount: 800_000 }]);
  expect(results).toEqual([
    outbid('one', 800_000),
    { participantId: 'two', outcome: 'won', price: 800_000, code: 'BOUGHT_NOW' },
    outbid('three', 800_000),
  ]);
});
