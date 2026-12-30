import { z } from 'zod';

export const displayNameSchema = z
  .string('Enter a display name')
  .trim()
  .min(1, 'Enter a display name')
  .max(50, 'Use at most 50 characters');

export const emailAddressSchema = z
  .string('Enter your email address')
  .trim()
  .min(1, 'Enter your email address')
  .pipe(z.email('Enter an address like name@example.com'));

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const newPasswordSchema = z
  .string('Enter a password')
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`);
