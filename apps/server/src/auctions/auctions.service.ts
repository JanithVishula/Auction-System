import type {
  AuctionCheck,
  CancelAuction,
  CreateAuction,
  OwnAuction,
  OwnAuctionSummary,
  Problem,
  UpdateAuction,
} from '@auction/contracts';
import { englishTemplate } from '@auction/engine';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { auctions, auditEvents, items } from '../database/schema.js';
import { ApiError } from '../http/api-error.js';
import type { Database } from '../infrastructure/database.js';
import { DATABASE } from '../infrastructure/tokens.js';
import { checkAuction } from './check-auction.js';

type AuctionRow = typeof auctions.$inferSelect;
type ItemRow = typeof items.$inferSelect;
type OwnRow = { auction: AuctionRow; item: ItemRow };
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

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
  cancelReason: auction.cancelReason,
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
    const { auction, item } = await this.findOwn(this.database, organiserId, id);
    return toOwnAuction(auction, item);
  }

  async check(organiserId: string, id: string): Promise<AuctionCheck> {
    const { auction } = await this.findOwn(this.database, organiserId, id);
    if (auction.status !== 'draft') return { problems: [] };
    return { problems: checkAuction(auction, await currentTime(this.database)) };
  }

  update(organiserId: string, id: string, changes: UpdateAuction): Promise<OwnAuction> {
    return this.change(organiserId, id, async (tx, before, now) => {
      const { status } = before.auction;
      const bidsMayExist = before.auction.startAt !== null && before.auction.startAt <= now;
      if (status !== 'draft' && (status !== 'scheduled' || bidsMayExist)) {
        throw conflict('AUCTION_LOCKED', 'An auction cannot be changed once bidding opens', status);
      }

      const { title, description, details, rules } = changes;
      const startAt = toDate(changes.startAt);
      const endAt = toDate(changes.endAt);

      // People can already see a scheduled auction, so it must stay complete.
      if (status === 'scheduled') {
        const { auction } = before;
        const settings = {
          status,
          startAt: startAt === undefined ? auction.startAt : startAt,
          endAt: endAt === undefined ? auction.endAt : endAt,
          rules: rules ?? auction.rules,
        };
        refuseProblems(checkAuction(settings, now));
        await record(tx, id, organiserId, now, 'changed', changes);
      }

      await saveAuction(tx, id, { startAt, endAt, rules, updatedAt: now });
      if (title !== undefined || description !== undefined || details !== undefined) {
        await tx.update(items).set({ title, description, details }).where(eq(items.auctionId, id));
      }
    });
  }

  publish(organiserId: string, id: string): Promise<OwnAuction> {
    return this.change(organiserId, id, async (tx, { auction, item }, now) => {
      if (auction.status !== 'draft') {
        throw conflict('ALREADY_PUBLISHED', 'This auction is already published', auction.status);
      }
      refuseProblems(checkAuction(auction, now));

      const published = await saveAuction(tx, id, {
        status: auction.startAt ? 'scheduled' : 'open',
        startAt: auction.startAt ?? now,
        updatedAt: now,
      });
      await record(tx, id, organiserId, now, 'published', toOwnAuction(published, item));
    });
  }

  cancel(organiserId: string, id: string, { reason }: CancelAuction): Promise<OwnAuction> {
    return this.change(organiserId, id, async (tx, { auction: { status } }, now) => {
      if (status !== 'scheduled' && status !== 'open' && status !== 'closed') {
        throw conflict('CANNOT_CANCEL', `A ${status} auction cannot be cancelled`, status);
      }
      await saveAuction(tx, id, { status: 'cancelled', cancelReason: reason, updatedAt: now });
      await record(tx, id, organiserId, now, 'cancelled', { reason, previousStatus: status });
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
      return toOwnAuction(after.auction, after.item);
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
    return row;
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

async function record(
  tx: Transaction,
  auctionId: string,
  actorId: string,
  createdAt: Date,
  type: 'published' | 'changed' | 'cancelled',
  data: object,
): Promise<void> {
  await tx.insert(auditEvents).values({ auctionId, actorId, createdAt, type, data });
}

/** PostgreSQL's clock, so that the API and the worker always agree on the time. */
async function currentTime(database: Database | Transaction): Promise<Date> {
  const { rows } = await database.execute<{ ms: number }>(
    sql`select (extract(epoch from clock_timestamp()) * 1000)::float8 as ms`,
  );
  if (!rows[0]) throw new Error('PostgreSQL did not return the time');
  return new Date(rows[0].ms);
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
