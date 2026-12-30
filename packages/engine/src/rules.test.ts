import { expect, test } from 'vitest';
import { draftRuleSetSchema, englishTemplate, ruleSetSchema } from './rules.js';
import { carSale } from './testing/car-sale.js';

const rules = carSale();
const problemPaths = (input: unknown) =>
  ruleSetSchema.safeParse(input).error?.issues.map((issue) => issue.path.join('.')) ?? [];

test('accepts a simple car sale, with or without the optional prices', () => {
  const full = carSale({ format: { buyNowPrice: 800_000 }, winners: { reserve: 700_000 } });
  expect(ruleSetSchema.parse(rules)).toEqual(rules);
  expect(ruleSetSchema.parse(full)).toEqual(full);
  expect(ruleSetSchema.parse({ ...rules, timing: [] }).timing).toEqual([]);
});

test('the English template is a valid draft that only misses its two prices', () => {
  expect(draftRuleSetSchema.parse(englishTemplate())).toEqual(englishTemplate());
  expect(problemPaths(englishTemplate())).toEqual(['format.startPrice', 'format.minIncrease']);
});

test.each([0, -1, 0.5, 1_000_000_000_001, NaN, Infinity, '100', undefined])(
  'refuses %s as a price',
  (amount) => {
    for (const setting of ['startPrice', 'minIncrease', 'buyNowPrice']) {
      const input = { ...rules, format: { ...rules.format, [setting]: amount } };
      expect(problemPaths(input)).toEqual([`format.${setting}`]);
    }
    const input = { ...rules, winners: { ...rules.winners, reserve: amount } };
    expect(problemPaths(input)).toEqual(['winners.reserve']);
  },
);

test.each([0, 1.5, 3601])('refuses %s seconds as the late-bid window', (windowSeconds) => {
  const input = { ...rules, timing: [{ ...rules.timing[0], windowSeconds }] };
  expect(problemPaths(input)).toEqual(['timing.0.windowSeconds']);
});

test.each([
  ['an unknown currency', { ...rules, currency: { type: 'money', code: 'ABC' } }],
  ['an unknown format', { ...rules, format: { ...rules.format, type: 'dutch' } }],
  ['an unknown version', { ...rules, format: { ...rules.format, version: 2 } }],
  ['a setting that does not exist', { ...rules, format: { ...rules.format, maximum: 5 } }],
])('refuses %s', (_name, input) => {
  expect(ruleSetSchema.safeParse(input).success).toBe(false);
});

test('the "buy now" price must be above the start price', () => {
  const withBuyNow = (buyNowPrice: number) => problemPaths(carSale({ format: { buyNowPrice } }));
  expect(withBuyNow(500_000)).toEqual(['format.buyNowPrice']);
  expect(withBuyNow(500_001)).toEqual([]);
});

test('the reserve must be above the start price and not above the "buy now" price', () => {
  const withReserve = (reserve: number) =>
    problemPaths(carSale({ format: { buyNowPrice: 800_000 }, winners: { reserve } }));
  expect(withReserve(500_000)).toEqual(['winners.reserve']);
  expect(withReserve(500_001)).toEqual([]);
  expect(withReserve(800_000)).toEqual([]);
  expect(withReserve(800_001)).toEqual(['winners.reserve']);
});
