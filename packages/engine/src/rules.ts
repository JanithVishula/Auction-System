import { z } from 'zod';
import { englishDraftSettings, englishSettings } from './blocks/english/english.js';
import { extendOnLateBidSettings } from './blocks/extend-on-late-bid/extend-on-late-bid.js';
import { highestBidSettings } from './blocks/highest-bid/highest-bid.js';

const currencies = new Set(Intl.supportedValuesOf('currency'));

const slots = z.strictObject({
  schemaVersion: z.literal(1),
  currency: z.strictObject({
    type: z.literal('money'),
    code: z.string().refine((code) => currencies.has(code), 'Choose a currency, such as USD'),
  }),
  format: englishSettings,
  timing: z.array(extendOnLateBidSettings).max(5),
  winners: highestBidSettings,
});

/** Rules that are still being written: each filled-in setting is valid, but some may be empty. */
export const draftRuleSetSchema = slots.extend({ format: englishDraftSettings });

export type DraftRuleSet = z.infer<typeof draftRuleSetSchema>;

/** An auction's rules. They are stored as data and never contain code. */
export const ruleSetSchema = slots
  // Settings that are fine alone but make no sense together.
  .superRefine(({ format, winners }, ctx) => {
    // Each setting must be valid first, so one mistake gives one message.
    if (ctx.issues.length > 0) return;

    const { startPrice, buyNowPrice } = format;
    const { reserve } = winners;
    const problem = (path: string[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });

    if (buyNowPrice !== null && buyNowPrice <= startPrice) {
      problem(['format', 'buyNowPrice'], 'The "buy now" price must be above the start price');
    }
    if (reserve !== null && reserve <= startPrice) {
      problem(['winners', 'reserve'], 'The reserve price must be above the start price');
    }
    if (reserve !== null && buyNowPrice !== null && reserve > buyNowPrice) {
      problem(['winners', 'reserve'], 'The reserve price cannot be above the "buy now" price');
    }
  });

export type RuleSet = z.infer<typeof ruleSetSchema>;

/** What a new English auction starts with. */
export function englishTemplate(): DraftRuleSet {
  return {
    schemaVersion: 1,
    currency: { type: 'money', code: 'USD' },
    format: {
      type: 'english',
      version: 1,
      startPrice: null,
      minIncrease: null,
      buyNowPrice: null,
    },
    timing: [{ type: 'extend-on-late-bid', version: 1, windowSeconds: 120 }],
    winners: { type: 'highest-bid', version: 1, reserve: null },
  };
}
