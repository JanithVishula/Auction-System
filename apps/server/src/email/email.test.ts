import { describe, expect, it } from 'vitest';
import { emailSchema, renderEmail } from './email.js';

const url = 'http://localhost:5173/reset-password?token=abc';

describe('renderEmail', () => {
  it.each(['confirm-email', 'reset-password', 'already-registered'] as const)(
    'puts the link on its own line in %s',
    (template) => {
      const { subject, text } = renderEmail({ template, to: 'ann@example.com', url });
      expect(subject).not.toBe('');
      expect(text.split('\n')).toContain(url);
    },
  );
});

describe('auction emails', () => {
  const common = { to: 'ann@example.com', url, title: 'Toyota Corolla', currency: 'USD' };
  const sold = { ...common, winningBid: 520_000 };
  const unsold = { ...common, winningBid: null };

  it.each([
    [{ template: 'auction-won', ...sold }, 'You won: Toyota Corolla', 'for $5,200.00.'],
    [{ template: 'auction-lost', ...sold }, 'Auction ended: Toyota Corolla', 'for $5,200.00.'],
    [{ template: 'auction-lost', ...unsold }, 'Auction ended: Toyota Corolla', 'without a winner'],
    [{ template: 'auction-ended', ...sold, hasBids: true }, 'Sold: Toyota Corolla', '$5,200.00'],
    [
      { template: 'auction-ended', ...unsold, hasBids: true },
      'Not sold: Toyota Corolla',
      'reserve',
    ],
    [
      { template: 'auction-ended', ...unsold, hasBids: false },
      'Not sold: Toyota Corolla',
      'nobody',
    ],
    [{ template: 'auction-cancelled', ...common }, 'Auction cancelled: Toyota Corolla', 'reason'],
  ] as const)('%o', (email, subject, words) => {
    const rendered = renderEmail(emailSchema.parse(email));
    expect(rendered.subject).toBe(subject);
    expect(rendered.text).toContain(words);
    expect(rendered.text.split('\n')).toContain(url);
  });
});

describe('emailSchema', () => {
  it('refuses an unknown template', () => {
    const email = { template: 'other', to: 'ann@example.com', url };
    expect(emailSchema.safeParse(email).success).toBe(false);
  });
});
