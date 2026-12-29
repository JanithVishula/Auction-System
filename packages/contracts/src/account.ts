import { z } from 'zod';

export const displayNameSchema = z
  .string('Enter a display name')
  .trim()
  .min(1, 'Enter a display name')
  .max(50, 'Use at most 50 characters');

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
