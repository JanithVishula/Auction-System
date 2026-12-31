import { formatMoney } from '@auction/contracts';
import { z } from 'zod';

const auctionEnd = {
  to: z.email(),
  url: z.url(),
  title: z.string(),
  currency: z.string(),
  /** Null means that nobody won. */
  winningBid: z.number().nullable(),
};

/**
 * What an email job carries. Bodies are plain text. The only text by users is the title of an
 * auction, and only for people who chose to join it. Names, reasons and email addresses stay
 * on the website.
 */
export const emailSchema = z.discriminatedUnion('template', [
  z.object({ template: z.literal('confirm-email'), to: z.email(), url: z.url() }),
  z.object({ template: z.literal('reset-password'), to: z.email(), url: z.url() }),
  z.object({ template: z.literal('already-registered'), to: z.email(), url: z.url() }),
  z.object({ template: z.literal('auction-won'), ...auctionEnd }),
  z.object({ template: z.literal('auction-lost'), ...auctionEnd }),
  z.object({ template: z.literal('auction-ended'), ...auctionEnd, hasBids: z.boolean() }),
  z.object({
    template: z.literal('auction-cancelled'),
    to: z.email(),
    url: z.url(),
    title: z.string(),
  }),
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
    case 'auction-won':
      return {
        subject: `You won: ${email.title}`,
        text: lines(
          `You won the auction "${email.title}"${priceOf(email)}.`,
          'Sign in to see how to reach the organiser, so you can arrange payment and handover:',
          email.url,
        ),
      };
    case 'auction-lost':
      return {
        subject: `Auction ended: ${email.title}`,
        text: lines(
          email.winningBid === null
            ? `The auction "${email.title}" has ended without a winner, because no bid reached the reserve price.`
            : `The auction "${email.title}" has ended and you did not win. It was sold${priceOf(email)}.`,
          email.url,
        ),
      };
    case 'auction-ended':
      return email.winningBid === null
        ? {
            subject: `Not sold: ${email.title}`,
            text: lines(
              `Your auction "${email.title}" has ended without a winner, because ${
                email.hasBids ? 'no bid reached your reserve price' : 'nobody bid'
              }.`,
              email.url,
            ),
          }
        : {
            subject: `Sold: ${email.title}`,
            text: lines(
              `Your auction "${email.title}" has ended. It was sold${priceOf(email)}.`,
              'Sign in to see how to reach the winner, so you can arrange payment and handover:',
              email.url,
            ),
          };
    case 'auction-cancelled':
      return {
        subject: `Auction cancelled: ${email.title}`,
        text: lines(
          `The organiser cancelled the auction "${email.title}". Any bids no longer count.`,
          'You can read the reason here:',
          email.url,
        ),
      };
  }
}

const priceOf = ({ winningBid, currency }: { winningBid: number | null; currency: string }) =>
  winningBid === null ? '' : ` for ${formatMoney(winningBid, currency)}`;

const lines = (...paragraphs: string[]) => `${paragraphs.join('\n\n')}\n`;
