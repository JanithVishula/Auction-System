import { expect, test } from 'vitest';
import { ruleSetSchema } from './rules.js';

const carSale = {
  schemaVersion: 1,
  currency: { type: 'money', code: 'USD' },
  format: { type: 'english', version: 1, startPrice: 500_000, minIncrease: 10_000 },
};

test('accepts the rules of a simple car sale', () => {
  expect(ruleSetSchema.parse(carSale)).toEqual(carSale);
});

test.each([0, -1, 0.5, 1_000_000_000_001, NaN, Infinity, '100', undefined])(
  'refuses %s as a start price or minimum increase',
  (amount) => {
    for (const setting of ['startPrice', 'minIncrease']) {
      const rules = { ...carSale, format: { ...carSale.format, [setting]: amount } };
      const result = ruleSetSchema.safeParse(rules);
      expect(result.error?.issues.map((issue) => issue.path)).toEqual([['format', setting]]);
    }
  },
);

test.each([
  ['an unknown currency', { ...carSale, currency: { type: 'money', code: 'ABC' } }],
  ['an unknown format', { ...carSale, format: { ...carSale.format, type: 'dutch' } }],
  ['an unknown version', { ...carSale, format: { ...carSale.format, version: 2 } }],
  ['a setting that does not exist', { ...carSale, format: { ...carSale.format, maximum: 5 } }],
])('refuses %s', (_name, rules) => {
  expect(ruleSetSchema.safeParse(rules).success).toBe(false);
});
