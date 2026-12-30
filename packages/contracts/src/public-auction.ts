import { minimumBid, reserveMet } from '@auction/engine';
import { z } from 'zod';
import {
  itemDetailSchema,
  timeSchema,
  type OwnAuction,
  type OwnAuctionSummary,
} from './auction.js';
import { photoSchema } from './photo.js';

/** What visitors see. The clock may run a moment late, so this follows the times themselves. */
const phaseSchema = z.enum(['scheduled', 'open', 'ended', 'cancelled']);

export type Phase = z.infer<typeof phaseSchema>;

type Timing = Pick<OwnAuctionSummary, 'status' | 'startAt' | 'endAt'>;

export function phaseOf({ status, startAt, endAt }: Timing, now: Date): Phase {
  if (status === 'cancelled') return 'cancelled';
  if (status === 'closed' || status === 'completed') return 'ended';
  if (endAt !== null && new Date(endAt) <= now) return 'ended';
  if (startAt !== null && new Date(startAt) > now) return 'scheduled';
  return 'open';
}

export const PHASE_FILTERS = ['open', 'scheduled', 'ended'] as const;

/** Query of GET /api/auctions. "ended" includes cancelled auctions. */
export const browseAuctionsSchema = z.object({
  q: z.string().trim().max(100, 'Use at most 100 characters').default(''),
  phase: z.enum(PHASE_FILTERS).default('open'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export type BrowseAuctions = z.infer<typeof browseAuctionsSchema>;

export const auctionListingSchema = z.object({
  id: z.uuid(),
  phase: phaseSchema,
  title: z.string(),
  startAt: timeSchema,
  endAt: timeSchema,
  currency: z.string(),
  startPrice: z.number(),
  /** The highest bid, or null before the first one. */
  currentPrice: z.number().nullable(),
  /** The first photo. */
  photo: photoSchema.nullable(),
  buyNowPrice: z.number().nullable(),
});

/** Response of GET /api/auctions. */
export const auctionPageSchema = z.object({
  auctions: z.array(auctionListingSchema),
  hasMore: z.boolean(),
});

export type AuctionPage = z.infer<typeof auctionPageSchema>;

/** Response of GET /api/auctions/:id: an auction as anyone may see it. */
export const publicAuctionSchema = auctionListingSchema.extend({
  description: z.string(),
  details: z.array(itemDetailSchema),
  photos: z.array(photoSchema),
  organiserName: z.string(),
  minIncrease: z.number(),
  /** The lowest amount that the next bid may have. */
  minimumBid: z.number(),
  /** Only whether there is one. The amount is secret. */
  hasReserve: z.boolean(),
  /** Always true once there is a bid and no reserve. */
  reserveMet: z.boolean(),
  /** A bid this close to the end extends the auction. Null means that it never moves. */
  lateBidSeconds: z.number().nullable(),
  cancelReason: z.string().nullable(),
});

export type PublicAuction = z.infer<typeof publicAuctionSchema>;

/** Picks what is public, field by field, so that a new secret cannot slip through. */
export function toPublicAuction(own: OwnAuction, organiserName: string, now: Date): PublicAuction {
  const { currency, format, timing, winners } = own.rules;
  const { startPrice, minIncrease, buyNowPrice } = format;
  if (startPrice === null || minIncrease === null || own.endAt === null) {
    throw new Error('An incomplete auction cannot be shown');
  }
  return {
    id: own.id,
    phase: phaseOf(own, now),
    title: own.title,
    startAt: own.startAt ?? now.toISOString(),
    endAt: own.endAt,
    currency: currency.code,
    startPrice,
    currentPrice: own.currentPrice,
    buyNowPrice,
    description: own.description,
    details: own.details,
    photo: own.photos[0] ?? null,
    photos: own.photos,
    organiserName,
    minIncrease,
    minimumBid: minimumBid({ startPrice, minIncrease, buyNowPrice }, own.currentPrice),
    hasReserve: winners.reserve !== null,
    reserveMet: reserveMet(winners, own.currentPrice),
    lateBidSeconds: timing.length ? Math.max(...timing.map((block) => block.windowSeconds)) : null,
    cancelReason: own.cancelReason,
  };
}
