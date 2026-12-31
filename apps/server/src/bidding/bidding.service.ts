import {
  formatMoney,
  phaseOf,
  type Bid,
  type BidHistory,
  type Participation,
  type PlaceBid,
} from '@auction/contracts';
import { evaluateBid, ruleSetSchema, type Effect, type Rejection } from '@auction/engine';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, max, ne } from 'drizzle-orm';
import { toSummary, type AuctionRow, type ItemRow } from '../auctions/own-auction.js';
import { currentTime } from '../database/current-time.js';
import { recordEvent, type Transaction } from '../database/record-event.js';
import { auctions, bids, items, participants } from '../database/schema.js';
import { ApiError } from '../http/api-error.js';
import type { Database } from '../infrastructure/database.js';
import { RateLimiter } from '../infrastructure/rate-limiter.js';
import { DATABASE } from '../infrastructure/tokens.js';

export const BID_LIMIT = { name: 'bid', max: 30, windowSeconds: 60 };
export const HISTORY_SIZE = 100;

type Published = { auction: AuctionRow; item: ItemRow };
type BidRow = typeof bids.$inferSelect;
type ParticipantRow = typeof participants.$inferSelect;

/** Joining and bidding. No other code may add bids. */
@Injectable()
export class BiddingService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
  ) {}

  async participation(userId: string, auctionId: string): Promise<Participation> {
    const { auction } = await findPublished(this.database, auctionId);
    return toParticipation(auction, userId, await findParticipant(this.database, userId, auction));
  }

  join(userId: string, auctionId: string): Promise<Participation> {
    return this.whileLocked(auctionId, async (tx, { auction, item }, now) => {
      const joined = await findParticipant(tx, userId, auction);
      if (joined) return toParticipation(auction, userId, joined);

      if (auction.organiserId === userId) {
        const message = 'You cannot join your own auction';
        throw new ApiError(HttpStatus.FORBIDDEN, 'ORGANISER_CANNOT_BID', message);
      }
      const phase = phaseOf(toSummary(auction, item), now);
      if (phase !== 'scheduled' && phase !== 'open') {
        throw new ApiError(HttpStatus.CONFLICT, 'AUCTION_ENDED', 'This auction is over');
      }

      const [last] = await tx
        .select({ number: max(participants.number) })
        .from(participants)
        .where(eq(participants.auctionId, auctionId));
      const number = (last?.number ?? 0) + 1;
      const [participant] = await tx
        .insert(participants)
        .values({ auctionId, userId, number, joinedAt: now })
        .returning();
      if (!participant) throw new Error('The participant was not saved');
      await recordEvent(tx, auctionId, userId, now, 'joined', { bidder: aliasOf(number) });
      return toParticipation(auction, userId, participant);
    });
  }

  /** docs/DESIGN.md, section 5.1. */
  async placeBid(userId: string, auctionId: string, bid: PlaceBid): Promise<Bid> {
    const wait = await this.limiter.hit(BID_LIMIT, userId);
    if (wait > 0) {
      const message = `You are bidding very quickly. Try again in ${wait} seconds`;
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_REQUESTS', message);
    }

    const outcome = await this.whileLocked(auctionId, async (tx, { auction, item }, now) => {
      const participant = await findParticipant(tx, userId, auction);
      const earlier = await tx
        .select()
        .from(bids)
        .where(eq(bids.auctionId, auctionId))
        .orderBy(bids.seq);

      const repeated = earlier.find(
        (row) => row.participantId === participant?.id && row.requestId === bid.requestId,
      );
      if (repeated && participant) {
        if (repeated.amount === bid.amount) return toBid(repeated, participant.number);
        const message = 'This request was already used for another bid';
        throw new ApiError(HttpStatus.CONFLICT, 'REQUEST_ALREADY_USED', message);
      }

      const rules = ruleSetSchema.parse(auction.rules);
      const { status, organiserId, startAt, endAt } = auction;
      if (!startAt || !endAt) throw new Error('A published auction has no times');
      const decision = evaluateBid(
        rules,
        {
          // The worker may mark it open a moment late. The start time is what counts.
          status: status === 'scheduled' && startAt <= now ? 'open' : status,
          organiserId,
          endsAt: endAt,
          bids: earlier,
        },
        { amount: bid.amount, bidder: { userId, participation: participant ? 'active' : 'none' } },
        now,
      );

      if (!decision.accepted) {
        const { code, data } = decision;
        const details = { amount: bid.amount, code, data };
        await recordEvent(tx, auctionId, userId, now, 'bidRejected', details);
        // Returned, not thrown, because an error would undo the line above.
        return explain(decision, rules.currency.code);
      }
      // The engine only accepts bids from participants.
      if (!participant) throw new Error('A bid was accepted from someone who has not joined');

      const [saved] = await tx
        .insert(bids)
        .values({
          ...bid,
          auctionId,
          itemId: item.id,
          participantId: participant.id,
          seq: earlier.length + 1,
          placedAt: now,
        })
        .returning();
      if (!saved) throw new Error('The bid was not saved');
      for (const effect of decision.effects) await apply(tx, effect, auction, item, now);
      const accepted = toBid(saved, participant.number);
      const details = { ...accepted, effects: decision.effects };
      await recordEvent(tx, auctionId, userId, now, 'bidAccepted', details);
      return accepted;
    });

    if (outcome instanceof ApiError) throw outcome;
    return outcome;
  }

  async history(auctionId: string): Promise<BidHistory> {
    await findPublished(this.database, auctionId);
    const rows = await this.database
      .select({ bid: bids, number: participants.number })
      .from(bids)
      .innerJoin(participants, eq(participants.id, bids.participantId))
      .where(eq(bids.auctionId, auctionId))
      .orderBy(desc(bids.seq))
      .limit(HISTORY_SIZE);
    return {
      bids: rows.map(({ bid, number }) => toBid(bid, number)),
      total: rows[0]?.bid.seq ?? 0,
    };
  }

  /** Runs one change at a time for each auction. If it throws, nothing is saved. */
  private whileLocked<Result>(
    auctionId: string,
    run: (tx: Transaction, found: Published, now: Date) => Promise<Result>,
  ): Promise<Result> {
    return this.database.transaction(async (tx) => {
      await tx
        .select({ id: auctions.id })
        .from(auctions)
        .where(eq(auctions.id, auctionId))
        .for('update');
      const found = await findPublished(tx, auctionId);
      // Read after the lock, because a bid may wait for it until the auction is over.
      return run(tx, found, await currentTime(tx));
    });
  }
}

/** Saves what a bid changes, apart from the bid itself. */
async function apply(
  tx: Transaction,
  effect: Effect,
  auction: AuctionRow,
  item: ItemRow,
  now: Date,
): Promise<void> {
  if (effect.type === 'set-price') {
    await tx.update(items).set({ currentPrice: effect.price }).where(eq(items.id, item.id));
  } else {
    // "Buy now" ends the auction by moving its end to this moment.
    const endAt = effect.type === 'extend' ? effect.endsAt : now;
    await tx.update(auctions).set({ endAt }).where(eq(auctions.id, auction.id));
  }
}

/** Drafts do not exist for anyone here, not even for their organiser. */
export async function findPublished(
  database: Pick<Database, 'select'>,
  auctionId: string,
): Promise<Published> {
  const [found] = await database
    .select({ auction: auctions, item: items })
    .from(auctions)
    .innerJoin(items, eq(items.auctionId, auctions.id))
    .where(and(eq(auctions.id, auctionId), ne(auctions.status, 'draft')));
  if (!found) throw new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Auction not found');
  return found;
}

export async function findParticipant(
  database: Pick<Database, 'select'>,
  userId: string,
  { id }: AuctionRow,
): Promise<ParticipantRow | undefined> {
  const [participant] = await database
    .select()
    .from(participants)
    .where(and(eq(participants.auctionId, id), eq(participants.userId, userId)));
  return participant;
}

export const aliasOf = (number: number) => `Bidder ${number}`;

const toParticipation = (
  { organiserId }: AuctionRow,
  userId: string,
  participant: ParticipantRow | undefined,
): Participation => ({
  isOrganiser: organiserId === userId,
  alias: participant ? aliasOf(participant.number) : null,
});

const toBid = ({ seq, amount, placedAt }: BidRow, number: number): Bid => ({
  seq,
  bidder: aliasOf(number),
  amount,
  placedAt: placedAt.toISOString(),
});

/** Says exactly why a bid was refused (FR-BID-05). */
function explain(rejection: Rejection, currency: string): ApiError {
  const { code, data } = rejection;
  const refuse = (message: string, status = HttpStatus.CONFLICT) =>
    new ApiError(status, code, message, data);
  switch (code) {
    case 'AUCTION_NOT_OPEN':
      return refuse(
        rejection.data.status === 'scheduled'
          ? 'Bidding has not opened yet'
          : 'This auction is no longer open',
      );
    case 'AUCTION_ENDED':
      return refuse('This auction has ended');
    case 'ORGANISER_CANNOT_BID':
      return refuse('You cannot bid in your own auction', HttpStatus.FORBIDDEN);
    case 'NOT_A_PARTICIPANT':
      return refuse('Join this auction before bidding', HttpStatus.FORBIDDEN);
    case 'INVALID_AMOUNT':
      return refuse('Enter a valid amount', HttpStatus.BAD_REQUEST);
    case 'BID_TOO_LOW':
      return refuse(`The minimum bid is now ${formatMoney(rejection.data.minimum, currency)}`);
    case 'BID_ABOVE_BUY_NOW': {
      const price = formatMoney(rejection.data.buyNowPrice, currency);
      return refuse(`Bid at most ${price}, which buys the item at once`);
    }
  }
}
