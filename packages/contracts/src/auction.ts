import { draftRuleSetSchema } from '@auction/engine';
import { z } from 'zod';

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

const timeSchema = z.iso.datetime({ offset: true, error: 'Enter a date and time' });

/** Body of POST /api/auctions. */
export const createAuctionSchema = z.strictObject({ title: titleSchema });

export type CreateAuction = z.infer<typeof createAuctionSchema>;

/** Body of PATCH /api/auctions/:id. Anything left out stays as it was. */
export const updateAuctionSchema = z
  .strictObject({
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
  })
  .partial();

export type UpdateAuction = z.infer<typeof updateAuctionSchema>;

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
  rules: draftRuleSetSchema,
});

export type OwnAuction = z.infer<typeof ownAuctionSchema>;
