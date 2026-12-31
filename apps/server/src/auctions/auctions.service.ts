import type {
  AuctionCheck,
  CancelAuction,
  CreateAuction,
  OwnAuction,
  OwnAuctionSummary,
  Photo,
  Problem,
  UpdateAuction,
} from '@auction/contracts';
import { englishTemplate } from '@auction/engine';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Config } from '../config.js';
import { currentTime } from '../database/current-time.js';
import { recordEvent, type Transaction } from '../database/record-event.js';
import { auctions, items } from '../database/schema.js';
import { ApiError } from '../http/api-error.js';
import type { Database } from '../infrastructure/database.js';
import { CONFIG, DATABASE } from '../infrastructure/tokens.js';
import { emailCancelled } from '../notifications/auction-emails.js';
import { checkAuction } from './check-auction.js';
import {
  loadPhotos,
  toOwnAuction,
  toSummary,
  type AuctionRow,
  type ItemRow,
} from './own-auction.js';

export type OwnRow = { auction: AuctionRow; item: ItemRow; photos: Photo[] };

/** Undefined means "leave as it was", and null means "make empty". */
const toDate = (time: string | null | undefined) =>
  typeof time === 'string' ? new Date(time) : time;

@Injectable()
export class AuctionsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  create(organiserId: string, { title }: CreateAuction): Promise<OwnAuction> {
    return this.database.transaction(async (tx) => {
      const [auction] = await tx
        .insert(auctions)
        .values({ organiserId, rules: englishTemplate() })
        .returning();
      if (!auction) throw new Error('The auction was not saved');
      const [item] = await tx.insert(items).values({ auctionId: auction.id, title }).returning();
      if (!item) throw new Error('The item was not saved');
      return toOwnAuction(auction, item, []);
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
    const { auction, item, photos } = await this.findOwn(this.database, organiserId, id);
    return toOwnAuction(auction, item, photos);
  }

  async check(organiserId: string, id: string): Promise<AuctionCheck> {
    const { auction } = await this.findOwn(this.database, organiserId, id);
    if (auction.status !== 'draft') return { problems: [] };
    return { problems: checkAuction(auction, await currentTime(this.database)) };
  }

  update(organiserId: string, id: string, changes: UpdateAuction): Promise<OwnAuction> {
    return this.edit(organiserId, id, changes, async (tx, { auction }, now) => {
      const { title, description, details, rules } = changes;
      const startAt = toDate(changes.startAt);
      const endAt = toDate(changes.endAt);

      // People can already see a scheduled auction, so it must stay complete.
      if (auction.status === 'scheduled') {
        const settings = {
          status: auction.status,
          startAt: startAt === undefined ? auction.startAt : startAt,
          endAt: endAt === undefined ? auction.endAt : endAt,
          rules: rules ?? auction.rules,
        };
        refuseProblems(checkAuction(settings, now));
      }

      await saveAuction(tx, id, { startAt, endAt, rules, updatedAt: now });
      if (title !== undefined || description !== undefined || details !== undefined) {
        await tx.update(items).set({ title, description, details }).where(eq(items.auctionId, id));
      }
    });
  }

  /** A change to what is being sold, which is only allowed until bidding opens. */
  edit(
    organiserId: string,
    id: string,
    changes: object,
    apply: (tx: Transaction, before: OwnRow, now: Date) => Promise<void>,
  ): Promise<OwnAuction> {
    return this.change(organiserId, id, async (tx, before, now) => {
      const { status, startAt } = before.auction;
      const bidsMayExist = startAt !== null && startAt <= now;
      if (status !== 'draft' && (status !== 'scheduled' || bidsMayExist)) {
        throw conflict('AUCTION_LOCKED', 'An auction cannot be changed once bidding opens', status);
      }
      await apply(tx, before, now);
      await saveAuction(tx, id, { updatedAt: now });
      if (status === 'scheduled') await recordEvent(tx, id, organiserId, now, 'changed', changes);
    });
  }

  publish(organiserId: string, id: string): Promise<OwnAuction> {
    return this.change(organiserId, id, async (tx, { auction, item, photos }, now) => {
      if (auction.status !== 'draft') {
        throw conflict('ALREADY_PUBLISHED', 'This auction is already published', auction.status);
      }
      refuseProblems(checkAuction(auction, now));

      const published = await saveAuction(tx, id, {
        status: auction.startAt ? 'scheduled' : 'open',
        startAt: auction.startAt ?? now,
        updatedAt: now,
      });
      await recordEvent(
        tx,
        id,
        organiserId,
        now,
        'published',
        toOwnAuction(published, item, photos),
      );
    });
  }

  cancel(organiserId: string, id: string, { reason }: CancelAuction): Promise<OwnAuction> {
    return this.change(organiserId, id, async (tx, { auction, item }, now) => {
      const { status, endAt } = auction;
      // The highest bidder has won by then, even if the clock runs late.
      if ((status === 'scheduled' || status === 'open') && endAt !== null && endAt <= now) {
        throw conflict('CANNOT_CANCEL', 'An auction cannot be cancelled after it ends', status);
      }
      if (status !== 'scheduled' && status !== 'open' && status !== 'closed') {
        throw conflict('CANNOT_CANCEL', `A ${status} auction cannot be cancelled`, status);
      }
      await saveAuction(tx, id, { status: 'cancelled', cancelReason: reason, updatedAt: now });
      await recordEvent(tx, id, organiserId, now, 'cancelled', { reason, previousStatus: status });
      await emailCancelled(tx, { id, title: item.title, website: this.config.WEB_URL });
    });
  }

  /** Runs a change while nothing else can change the auction. If it fails, nothing is saved. */
  private change(
    organiserId: string,
    id: string,
    apply: (tx: Transaction, before: OwnRow, now: Date) => Promise<void>,
  ): Promise<OwnAuction> {
    return this.database.transaction(async (tx) => {
      await tx
        .select({ id: auctions.id })
        .from(auctions)
        .where(ownedBy(organiserId, id))
        .for('update');
      const before = await this.findOwn(tx, organiserId, id);
      // Read after the lock, because waiting for it takes time.
      await apply(tx, before, await currentTime(tx));
      const after = await this.findOwn(tx, organiserId, id);
      return toOwnAuction(after.auction, after.item, after.photos);
    });
  }

  private async findOwn(
    database: Database | Transaction,
    organiserId: string,
    id: string,
  ): Promise<OwnRow> {
    const [row] = await database
      .select({ auction: auctions, item: items })
      .from(auctions)
      .innerJoin(items, eq(items.auctionId, auctions.id))
      .where(ownedBy(organiserId, id));
    if (!row) throw notFound();
    const photos = await loadPhotos(database, [row.item.id]);
    return { ...row, photos: photos.get(row.item.id) ?? [] };
  }
}

async function saveAuction(
  tx: Transaction,
  id: string,
  values: Partial<typeof auctions.$inferInsert>,
): Promise<AuctionRow> {
  const [auction] = await tx.update(auctions).set(values).where(eq(auctions.id, id)).returning();
  if (!auction) throw new Error('The auction was not saved');
  return auction;
}

function refuseProblems(problems: Problem[]): void {
  if (problems.length === 0) return;
  throw new ApiError(HttpStatus.BAD_REQUEST, 'NOT_READY', 'Some settings need fixing first', {
    problems,
  });
}

const conflict = (code: string, message: string, status: string) =>
  new ApiError(HttpStatus.CONFLICT, code, message, { status });

const ownedBy = (organiserId: string, id: string) =>
  and(eq(auctions.id, id), eq(auctions.organiserId, organiserId));

/** The same answer for "does not exist" and "not yours", so nobody can find out which. */
const notFound = () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Auction not found');
