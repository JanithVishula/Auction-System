import {
  auctionListingSchema,
  toPublicAuction,
  type AuctionPage,
  type BrowseAuctions,
  type Photo,
  type PublicAuction,
} from '@auction/contracts';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt, ilike, inArray, lte, ne, or, type SQL } from 'drizzle-orm';
import { currentTime } from '../database/current-time.js';
import { auctions, items, users } from '../database/schema.js';
import { ApiError } from '../http/api-error.js';
import type { Database } from '../infrastructure/database.js';
import { DATABASE } from '../infrastructure/tokens.js';
import { loadPhotos, toOwnAuction } from './own-auction.js';

export const PAGE_SIZE = 20;

/** What anyone may see, without signing in. */
@Injectable()
export class PublicAuctionsService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async browse({ q, phase, page }: BrowseAuctions): Promise<AuctionPage> {
    const now = await currentTime(this.database);
    const order = {
      open: asc(auctions.endAt),
      scheduled: asc(auctions.startAt),
      ended: desc(auctions.endAt),
    };
    const rows = await this.select()
      .where(and(ne(auctions.status, 'draft'), inPhase(phase, now), matches(q)))
      .orderBy(order[phase], desc(auctions.id))
      // One extra row shows whether there is another page.
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
    const shown = rows.slice(0, PAGE_SIZE);
    const photos = await loadPhotos(
      this.database,
      shown.map(({ item }) => item.id),
    );
    return {
      auctions: shown.map((row) =>
        auctionListingSchema.parse(toPublic(row, photos.get(row.item.id), now)),
      ),
      hasMore: rows.length > PAGE_SIZE,
    };
  }

  async get(id: string): Promise<PublicAuction> {
    const [row] = await this.select().where(and(eq(auctions.id, id), ne(auctions.status, 'draft')));
    if (!row) throw new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Auction not found');
    const photos = await loadPhotos(this.database, [row.item.id]);
    return toPublic(row, photos.get(row.item.id), await currentTime(this.database));
  }

  private select() {
    return this.database
      .select({ auction: auctions, item: items, organiserName: users.displayName })
      .from(auctions)
      .innerJoin(items, eq(items.auctionId, auctions.id))
      .innerJoin(users, eq(users.id, auctions.organiserId))
      .$dynamic();
  }
}

type Row = {
  auction: typeof auctions.$inferSelect;
  item: typeof items.$inferSelect;
  organiserName: string;
};

const toPublic = ({ auction, item, organiserName }: Row, photos: Photo[] = [], now: Date) =>
  toPublicAuction(toOwnAuction(auction, item, photos), organiserName, now);

/** The same rules as `phaseOf` in contracts, for searching. */
function inPhase(phase: BrowseAuctions['phase'], now: Date): SQL | undefined {
  const running = inArray(auctions.status, ['scheduled', 'open']);
  if (phase === 'open') return and(running, lte(auctions.startAt, now), gt(auctions.endAt, now));
  if (phase === 'scheduled') return and(running, gt(auctions.startAt, now));
  return or(
    inArray(auctions.status, ['closed', 'completed', 'cancelled']),
    lte(auctions.endAt, now),
  );
}

/** Every word must appear in the title or the description. */
function matches(search: string): SQL | undefined {
  const words = search.split(/\s+/).filter(Boolean);
  return and(
    ...words.map((word) => {
      // % and _ have a special meaning in ILIKE.
      const pattern = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
      return or(ilike(items.title, pattern), ilike(items.description, pattern));
    }),
  );
}
