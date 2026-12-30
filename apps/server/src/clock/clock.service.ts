import { closeAuction, ruleSetSchema, type Result } from '@auction/engine';
import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { and, asc, eq, inArray, lte, or } from 'drizzle-orm';
import { currentTime } from '../database/current-time.js';
import { recordEvent, type Transaction } from '../database/record-event.js';
import { auctions, bids, items, results } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';
import { EverySecond, reasonFor } from '../infrastructure/every-second.js';
import { DATABASE } from '../infrastructure/tokens.js';

const BATCH_SIZE = 100;
const LATE_MS = 10_000;

/**
 * Opens and closes auctions on time (docs/DESIGN.md, section 5.2). Needs only PostgreSQL.
 * Running it late, twice or in several workers at once gives the same results.
 */
@Injectable()
export class ClockService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Clock');
  private readonly loop = new EverySecond('The auction clock', this.logger, () => this.tick());
  /** Auctions that could not be moved on, so that each is reported once. */
  private readonly stuck = new Set<string>();

  constructor(@Inject(DATABASE) private readonly database: Database) {}

  onApplicationBootstrap(): void {
    this.loop.start();
  }

  /** Runs before the database connection closes, so a started change can finish. */
  beforeApplicationShutdown(): Promise<void> {
    return this.loop.stop();
  }

  /** Moves every overdue auction on. Returns whether more may be waiting. */
  async tick(): Promise<boolean> {
    const now = await currentTime(this.database);
    const due = await this.database
      .select({ id: auctions.id })
      .from(auctions)
      .where(
        and(
          inArray(auctions.status, ['scheduled', 'open']),
          or(
            lte(auctions.endAt, now),
            and(eq(auctions.status, 'scheduled'), lte(auctions.startAt, now)),
          ),
        ),
      )
      .orderBy(asc(auctions.endAt))
      .limit(BATCH_SIZE);

    let moved = 0;
    for (const { id } of due) {
      try {
        await this.database.transaction((tx) => this.moveOn(tx, id));
        this.stuck.delete(id);
        moved++;
      } catch (error) {
        // One broken auction must not hold up the others.
        if (!this.stuck.has(id)) this.logger.error(`Auction ${id} is stuck: ${reasonFor(error)}`);
        this.stuck.add(id);
      }
    }
    return moved === BATCH_SIZE;
  }

  private async moveOn(tx: Transaction, id: string): Promise<void> {
    const [auction] = await tx.select().from(auctions).where(eq(auctions.id, id)).for('update');
    // Read after the lock, and everything is checked again: a bid may have extended the auction.
    const now = await currentTime(tx);
    if (!auction?.startAt || !auction.endAt) return;
    if (auction.status !== 'scheduled' && auction.status !== 'open') return;

    if (auction.status === 'scheduled' && auction.startAt <= now) {
      await tx.update(auctions).set({ status: 'open', updatedAt: now }).where(eq(auctions.id, id));
      await recordEvent(tx, id, null, now, 'opened', { startAt: auction.startAt });
    }
    if (auction.endAt > now) return;

    const found = await saveResults(tx, id, auction.rules, now);
    await tx
      .update(auctions)
      .set({ status: 'completed', updatedAt: now })
      .where(eq(auctions.id, id));
    await recordEvent(tx, id, null, now, 'completed', { endAt: auction.endAt, results: found });

    const late = now.getTime() - auction.endAt.getTime();
    if (late > LATE_MS) this.logger.warn(`Closed ${id} ${Math.round(late / 1000)} seconds late`);
    else this.logger.log(`Closed ${id}`);
  }
}

/** One result for everyone with a bid, worked out from the saved bids alone. */
async function saveResults(
  tx: Transaction,
  auctionId: string,
  rules: unknown,
  now: Date,
): Promise<Result[]> {
  const [item] = await tx
    .select({ id: items.id })
    .from(items)
    .where(eq(items.auctionId, auctionId));
  if (!item) throw new Error('The auction has no item');
  const placed = await tx
    .select({ participantId: bids.participantId, amount: bids.amount })
    .from(bids)
    .where(eq(bids.auctionId, auctionId))
    .orderBy(asc(bids.seq));

  const found = closeAuction(ruleSetSchema.parse(rules), placed);
  if (found.length > 0) {
    await tx.insert(results).values(
      found.map((result) => ({
        itemId: item.id,
        participantId: result.participantId,
        outcome: result.outcome,
        price: result.outcome === 'won' ? result.price : null,
        reasonCode: result.code,
        reasonData: 'data' in result ? result.data : {},
        createdAt: now,
      })),
    );
  }
  return found;
}
