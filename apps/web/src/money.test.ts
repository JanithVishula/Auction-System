import { formatMoney } from '@auction/contracts';
import { expect, test } from 'vitest';
import { moneyToText, suggestIncrease, textToMoney } from './money.js';

test.each([
  ['5000', 'USD', 500_000],
  [' 5,000.5 ', 'USD', 500_050],
  ['1,234,567.89', 'USD', 123_456_789],
  ['1.1', 'USD', 110],
  ['0.07', 'USD', 7],
  ['5000', 'JPY', 5000],
  ['1.234', 'KWD', 1234],
  ['', 'USD', null],
])('reads "%s" in %s', (text, currency, amount) => {
  expect(textToMoney(text, currency)).toBe(amount);
});

test.each(['5.000,00', '1.234', '1,23', '-5', '$5', '5e3', '1 000', '.', '5.'])(
  'does not guess what "%s" means',
  (text) => {
    expect(textToMoney(text, 'USD')).toBeNaN();
  },
);

test('does not accept decimals for a currency without them', () => {
  expect(textToMoney('50.5', 'JPY')).toBeNaN();
});

test('shows amounts', () => {
  expect(formatMoney(500_000, 'USD')).toBe('$5,000.00');
  expect(formatMoney(5000, 'JPY')).toBe('¥5,000');
});

test.each([1, 99, 100, 9950, 500_000, 1_000_000_000_000])('%d survives the form', (amount) => {
  for (const currency of ['USD', 'JPY', 'KWD']) {
    expect(textToMoney(moneyToText(amount, currency), currency)).toBe(amount);
  }
});

test.each([
  [500_000, 10_000],
  [100_000, 2000],
  [30_000, 500],
  [5000, 100],
  [1, 1],
])('for a start price of %d, suggests %d', (startPrice, increase) => {
  expect(suggestIncrease(startPrice)).toBe(increase);
});
