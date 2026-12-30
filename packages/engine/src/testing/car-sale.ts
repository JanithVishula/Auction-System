import type { RuleSet } from '../rules.js';

interface Changes {
  format?: Partial<RuleSet['format']>;
  winners?: Partial<RuleSet['winners']>;
}

/** The car sale from docs/REQUIREMENTS.md, section 6.1. Amounts are in cents. */
export function carSale(changes: Changes = {}): RuleSet {
  return {
    schemaVersion: 1,
    currency: { type: 'money', code: 'USD' },
    format: {
      type: 'english',
      version: 1,
      startPrice: 500_000,
      minIncrease: 10_000,
      buyNowPrice: null,
      ...changes.format,
    },
    timing: [{ type: 'extend-on-late-bid', version: 1, windowSeconds: 120 }],
    winners: { type: 'highest-bid', version: 1, reserve: null, ...changes.winners },
  };
}
