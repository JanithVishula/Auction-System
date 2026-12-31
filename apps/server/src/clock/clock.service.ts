import { closeAuction, ruleSetSchema, type Result, type RuleSet } from '@auction/engine';
import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { and, asc, eq, inArray, lte, or } from 'drizzle-orm';
import type { Config } from '../config.js';
import { currentTime } from '../database/current-time.js';
import { recordEvent, type Transaction } from '../database/record-event.js';
import { auctions, bids, items, results } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';
import { EverySecond, reasonFor } from '../infrastructure/every-second.js';
import { CONFIG, DATABASE } from '../infrastructure/tokens.js';
import { emailResults } from '../notifications/auction-emails.js';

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

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CONFIG) private readonly config: Pick<Config, 'WEB_URL'>,
  ) {}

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

    const [item] = await tx.select().from(items).where(eq(items.auctionId, id));
    if (!item) throw new Error('The auction has no item');
    const rules = ruleSetSchema.parse(auction.rules);
    const found = await saveResults(tx, id, item.id, rules, now);
    await tx
      .update(auctions)
      .set({ status: 'completed', updatedAt: now })
      .where(eq(auctions.id, id));
    await recordEvent(tx, id, null, now, 'completed', { endAt: auction.endAt, results: found });
    const about = {
      id,
      title: item.title,
      website: this.config.WEB_URL,
      organiserId: auction.organiserId,
      currency: rules.currency.code,
    };
    await emailResults(tx, about, found);

    const late = now.getTime() - auction.endAt.getTime();
    if (late > LATE_MS) this.logger.warn(`Closed ${id} ${Math.round(late / 1000)} seconds late`);
    else this.logger.log(`Closed ${id}`);
  }
}

/** One result for everyone with a bid, worked out from the saved bids alone. */
async function saveResults(
  tx: Transaction,
  auctionId: string,
  itemId: string,
  rules: RuleSet,
  now: Date,
): Promise<Result[]> {
  const placed = await tx
    .select({ participantId: bids.participantId, amount: bids.amount })
    .from(bids)
    .where(eq(bids.auctionId, auctionId))
    .orderBy(asc(bids.seq));

  const found = closeAuction(rules, placed);
  if (found.length > 0) {
    await tx.insert(results).values(
      found.map((result) => ({
        itemId,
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
