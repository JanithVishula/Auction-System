import { expect, test } from 'vitest';
import { carSale } from '../../testing/car-sale.js';
import { reserveMet } from './highest-bid.js';

const { winners: withReserve } = carSale({ winners: { reserve: 700_000 } });
const { winners: noReserve } = carSale();
const bids = (...amounts: number[]) => amounts.map((amount) => ({ participantId: 'one', amount }));

test('the reserve is met once the highest bid reaches it', () => {
  expect(reserveMet(withReserve, bids(500_000, 699_999))).toBe(false);
  expect(reserveMet(withReserve, bids(500_000, 700_000))).toBe(true);
  expect(reserveMet(withReserve, bids(750_000, 500_000))).toBe(true);
});

test('without a reserve, any bid is enough', () => {
  expect(reserveMet(noReserve, bids(1))).toBe(true);
});

test('without bids there is nothing to sell', () => {
  expect(reserveMet(withReserve, [])).toBe(false);
  expect(reserveMet(noReserve, [])).toBe(false);
});
