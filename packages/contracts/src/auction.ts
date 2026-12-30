import { draftRuleSetSchema } from '@auction/engine';
import { z } from 'zod';
import { photoSchema } from './photo.js';

// Control characters and broken emoji halves cannot be stored in PostgreSQL.
const ONE_LINE = /^[^\p{Cc}\p{Cs}]*$/u;
const SEVERAL_LINES = /^(?:[^\p{Cc}\p{Cs}]|[\n\r\t])*$/u;
const BAD_CHARACTERS = 'Remove the characters that cannot be shown';

const requiredLine = (max: number, message: string) =>
  z
    .string(message)
    .trim()
    .min(1, message)
    .max(max, `Use at most ${max} characters`)
    .regex(ONE_LINE, BAD_CHARACTERS);

const titleSchema = requiredLine(120, 'Enter a title');

/** A fact about the item, such as "Mileage: 42,000 km". */
export const itemDetailSchema = z.strictObject({
  name: requiredLine(50, 'Enter a name'),
  value: requiredLine(200, 'Enter a value'),
});

export type ItemDetail = z.infer<typeof itemDetailSchema>;

const auctionStatusSchema = z.enum([
  'draft',
  'scheduled',
  'open',
  'closed',
  'completed',
  'cancelled',
]);

/** Something to fix. The path names the field, such as "rules.format.startPrice". */
export const problemSchema = z.object({ path: z.string(), message: z.string() });

export type Problem = z.infer<typeof problemSchema>;

/** Response of GET /api/auctions/:id/check. The auction can be published if the list is empty. */
export const auctionCheckSchema = z.object({ problems: z.array(problemSchema) });

export type AuctionCheck = z.infer<typeof auctionCheckSchema>;

export const timeSchema = z.iso.datetime({ offset: true, error: 'Enter a date and time' });

/** Body of POST /api/auctions. */
export const createAuctionSchema = z.strictObject({ title: titleSchema });

export type CreateAuction = z.infer<typeof createAuctionSchema>;

/** Everything an organiser can set. */
export const auctionSettingsSchema = z.strictObject({
  title: titleSchema,
  description: z
    .string('Enter a description')
    .trim()
    .max(5000, 'Use at most 5000 characters')
    .regex(SEVERAL_LINES, BAD_CHARACTERS),
  details: z.array(itemDetailSchema).max(30, 'Use at most 30 details'),
  startAt: timeSchema.nullable(),
  endAt: timeSchema.nullable(),
  rules: draftRuleSetSchema,
});

/** Body of PATCH /api/auctions/:id. Anything left out stays as it was. */
export const updateAuctionSchema = auctionSettingsSchema.partial();

export type UpdateAuction = z.infer<typeof updateAuctionSchema>;

/** Body of POST /api/auctions/:id/cancel. Participants will see the reason. */
export const cancelAuctionSchema = z.strictObject({
  reason: z
    .string('Enter a reason')
    .trim()
    .min(1, 'Enter a reason')
    .max(500, 'Use at most 500 characters')
    .regex(SEVERAL_LINES, BAD_CHARACTERS),
});

export type CancelAuction = z.infer<typeof cancelAuctionSchema>;

/** One row of GET /api/me/auctions. */
export const ownAuctionSummarySchema = z.object({
  id: z.uuid(),
  status: auctionStatusSchema,
  title: z.string(),
  startAt: timeSchema.nullable(),
  endAt: timeSchema.nullable(),
  updatedAt: timeSchema,
});

export type OwnAuctionSummary = z.infer<typeof ownAuctionSummarySchema>;

/** An auction as its organiser sees it. Holds secrets, such as the reserve price. */
export const ownAuctionSchema = ownAuctionSummarySchema.extend({
  description: z.string(),
  details: z.array(itemDetailSchema),
  /** The first one is shown in lists. */
  photos: z.array(photoSchema),
  /** The highest bid, or null before the first one. */
  currentPrice: z.number().nullable(),
  rules: draftRuleSetSchema,
  cancelReason: z.string().nullable(),
});

export type OwnAuction = z.infer<typeof ownAuctionSchema>;
