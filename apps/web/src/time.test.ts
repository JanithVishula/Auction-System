import { expect, test } from 'vitest';
import { fieldToTime, formatSeconds, timeToField } from './time.js';

test('a time survives the form', () => {
  const iso = '2027-01-17T09:05:00.000Z';
  expect(timeToField(iso)).toMatch(/^2027-01-\d\dT\d\d:\d\d$/);
  expect(fieldToTime(timeToField(iso))).toBe(iso);
});

test('empty and impossible times', () => {
  expect(timeToField(null)).toBe('');
  expect(fieldToTime('')).toBeNull();
  expect(fieldToTime('invalid')).toBe('invalid');
});

test('lengths of time', () => {
  expect([60, 120, 90, 1].map(formatSeconds)).toEqual([
    '1 minute',
    '2 minutes',
    '90 seconds',
    '1 second',
  ]);
});
