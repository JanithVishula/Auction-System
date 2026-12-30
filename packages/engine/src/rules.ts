import { z } from 'zod';
import { englishSettings } from './blocks/english/english.js';

const currencies = new Set(Intl.supportedValuesOf('currency'));

/** An auction's rules. They are stored as data and never contain code. */
export const ruleSetSchema = z.strictObject({
  schemaVersion: z.literal(1),
  currency: z.strictObject({
    type: z.literal('money'),
    code: z.string().refine((code) => currencies.has(code), 'Choose a currency, such as USD'),
  }),
  format: englishSettings,
});

export type RuleSet = z.infer<typeof ruleSetSchema>;
