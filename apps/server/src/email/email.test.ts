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

describe('emailSchema', () => {
  it('refuses an unknown template', () => {
    const email = { template: 'other', to: 'ann@example.com', url };
    expect(emailSchema.safeParse(email).success).toBe(false);
  });
});
