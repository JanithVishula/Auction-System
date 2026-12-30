import { z } from 'zod';

export const AMOUNT_MAX = 1_000_000_000_000;

/** Money in the currency's smallest unit, such as cents, or whole points. Never a fraction. */
export const amountSchema = z
  .int({
    error: ({ input }) => (input == null ? 'Enter an amount' : 'Enter a whole amount'),
  })
  .min(1, 'Enter an amount above 0')
  .max(AMOUNT_MAX, 'This amount is too large');
