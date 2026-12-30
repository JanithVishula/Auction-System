import { expect, test } from 'vitest';
import { carSale } from '../../testing/car-sale.js';
import { reserveMet } from './highest-bid.js';

const { winners: withReserve } = carSale({ winners: { reserve: 700_000 } });
const { winners: noReserve } = carSale();

test('the reserve is met once the highest bid reaches it', () => {
  expect(reserveMet(withReserve, 699_999)).toBe(false);
  expect(reserveMet(withReserve, 700_000)).toBe(true);
});

test('without a reserve, any bid is enough', () => {
  expect(reserveMet(noReserve, 1)).toBe(true);
});

test('without bids there is nothing to sell', () => {
  expect(reserveMet(withReserve, null)).toBe(false);
  expect(reserveMet(noReserve, null)).toBe(false);
});
