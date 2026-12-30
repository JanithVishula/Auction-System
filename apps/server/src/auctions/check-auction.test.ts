import { englishTemplate } from '@auction/engine';
import { expect, test } from 'vitest';
import { checkAuction } from './check-auction.js';

const now = new Date('2027-01-10T12:00:00Z');
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const template = englishTemplate();
const complete = {
  status: 'draft',
  startAt: null,
  endAt: later(60),
  rules: { ...template, format: { ...template.format, startPrice: 100, minIncrease: 10 } },
};
const check = (changes: object) =>
  checkAuction({ ...complete, ...changes }, now).map(({ path, message }) => `${path}: ${message}`);

test('a complete auction has no problems', () => {
  expect(check({})).toEqual([]);
  expect(check({ startAt: later(1) })).toEqual([]);
  expect(check({ startAt: later(1), status: 'scheduled' })).toEqual([]);
});

test.each([
  ['no end', { endAt: null }, 'endAt: Choose an end time'],
  ['an end that is now', { endAt: now }, 'endAt: The end time has passed'],
  ['a start that is now', { startAt: now }, 'startAt: The start time has passed'],
  ['no start once scheduled', { status: 'scheduled' }, 'startAt: Choose a start time'],
  [
    'an end at the start',
    { startAt: later(60) },
    'endAt: The end time must be after the start time',
  ],
])('finds %s', (_name, changes, problem) => {
  expect(check(changes)).toEqual([problem]);
});

test('finds rules that do not fit together', () => {
  const rules = { ...complete.rules, winners: { ...template.winners, reserve: 50 } };
  expect(check({ rules })).toEqual([
    'rules.winners.reserve: The reserve price must be above the start price',
  ]);
});
