import { z } from 'zod';

/** What an email job carries. Bodies are plain text and never include text typed by users. */
export const emailSchema = z.discriminatedUnion('template', [
  z.object({ template: z.literal('confirm-email'), to: z.email(), url: z.url() }),
  z.object({ template: z.literal('reset-password'), to: z.email(), url: z.url() }),
  z.object({ template: z.literal('already-registered'), to: z.email(), url: z.url() }),
]);

export type Email = z.infer<typeof emailSchema>;

export const CONFIRM_EMAIL_HOURS = 24;
export const RESET_PASSWORD_HOURS = 1;

export function renderEmail(email: Email): { subject: string; text: string } {
  switch (email.template) {
    case 'confirm-email':
      return {
        subject: 'Confirm your email address',
        text: lines(
          'Welcome to Auction Platform. Open this link to confirm your email address:',
          email.url,
          `The link works for ${CONFIRM_EMAIL_HOURS} hours.`,
          'If you did not register, ignore this email and do not open the link.',
        ),
      };
    case 'reset-password':
      return {
        subject: 'Reset your password',
        text: lines(
          'Open this link to choose a new password:',
          email.url,
          `The link works once, for ${RESET_PASSWORD_HOURS} hour.`,
          'If you did not ask for this, ignore this email. Your password has not changed.',
        ),
      };
    case 'already-registered':
      return {
        subject: 'You already have an account',
        text: lines(
          'Someone tried to register with this email address, but it already has an account.',
          'If it was you, sign in here. You can also reset your password there:',
          email.url,
          'If it was not you, ignore this email. Nothing has changed.',
        ),
      };
  }
}

const lines = (...paragraphs: string[]) => `${paragraphs.join('\n\n')}\n`;
