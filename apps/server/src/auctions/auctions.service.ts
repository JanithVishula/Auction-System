import type {
  CreateAuction,
  OwnAuction,
  OwnAuctionSummary,
  UpdateAuction,
} from '@auction/contracts';
import { englishTemplate } from '@auction/engine';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { auctions, items } from '../database/schema.js';
import { ApiError } from '../http/api-error.js';
import type { Database } from '../infrastructure/database.js';
import { DATABASE } from '../infrastructure/tokens.js';

type AuctionRow = typeof auctions.$inferSelect;
type ItemRow = typeof items.$inferSelect;

const toSummary = (auction: AuctionRow, item: ItemRow): OwnAuctionSummary => ({
  id: auction.id,
  status: auction.status,
  title: item.title,
  startAt: auction.startAt?.toISOString() ?? null,
  endAt: auction.endAt?.toISOString() ?? null,
  updatedAt: auction.updatedAt.toISOString(),
});

const toOwnAuction = (auction: AuctionRow, item: ItemRow): OwnAuction => ({
  ...toSummary(auction, item),
  description: item.description,
  details: item.details,
  rules: auction.rules,
});

/** Undefined means "leave as it was", and null means "make empty". */
const toDate = (time: string | null | undefined) =>
  typeof time === 'string' ? new Date(time) : time;

@Injectable()
export class AuctionsService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  create(organiserId: string, { title }: CreateAuction): Promise<OwnAuction> {
    return this.database.transaction(async (tx) => {
      const [auction] = await tx
        .insert(auctions)
        .values({ organiserId, rules: englishTemplate() })
        .returning();
      if (!auction) throw new Error('The auction was not saved');
      const [item] = await tx.insert(items).values({ auctionId: auction.id, title }).returning();
      if (!item) throw new Error('The item was not saved');
      return toOwnAuction(auction, item);
    });
  }

  async listOwn(organiserId: string): Promise<OwnAuctionSummary[]> {
    const rows = await this.database
      .select()
      .from(auctions)
      .innerJoin(items, eq(items.auctionId, auctions.id))
      .where(eq(auctions.organiserId, organiserId))
      .orderBy(desc(auctions.updatedAt), desc(auctions.id));
    return rows.map((row) => toSummary(row.auctions, row.items));
  }

  async getOwn(organiserId: string, id: string): Promise<OwnAuction> {
    const [row] = await this.database
      .select()
      .from(auctions)
      .innerJoin(items, eq(items.auctionId, auctions.id))
      .where(ownedBy(organiserId, id));
    if (!row) throw notFound();
    return toOwnAuction(row.auctions, row.items);
  }

  update(organiserId: string, id: string, changes: UpdateAuction): Promise<OwnAuction> {
    return this.database.transaction(async (tx) => {
      // Locks the row, so the auction cannot be published halfway through this change.
      const [current] = await tx
        .select({ status: auctions.status })
        .from(auctions)
        .where(ownedBy(organiserId, id))
        .for('update');
      if (!current) throw notFound();
      if (current.status !== 'draft') {
        throw new ApiError(HttpStatus.CONFLICT, 'AUCTION_LOCKED', 'Only a draft can be changed', {
          status: current.status,
        });
      }

      const { title, description, details, startAt, endAt, rules } = changes;
      const [auction] = await tx
        .update(auctions)
        .set({ startAt: toDate(startAt), endAt: toDate(endAt), rules, updatedAt: new Date() })
        .where(eq(auctions.id, id))
        .returning();
      if (title !== undefined || description !== undefined || details !== undefined) {
        await tx.update(items).set({ title, description, details }).where(eq(items.auctionId, id));
      }
      const [item] = await tx.select().from(items).where(eq(items.auctionId, id));
      if (!auction || !item) throw new Error('The auction was not saved');
      return toOwnAuction(auction, item);
    });
  }
}

const ownedBy = (organiserId: string, id: string) =>
  and(eq(auctions.id, id), eq(auctions.organiserId, organiserId));

/** The same answer for "does not exist" and "not yours", so nobody can find out which. */
const notFound = () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Auction not found');
