import { resultSchema, type AuctionResults } from '@auction/contracts';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { items, participants, results, users } from '../database/schema.js';
import { ApiError } from '../http/api-error.js';
import type { Database } from '../infrastructure/database.js';
import { DATABASE } from '../infrastructure/tokens.js';
import { aliasOf, findParticipant, findPublished } from './bidding.service.js';

/** How an auction ended, showing each person only what they may know. */
@Injectable()
export class ResultsService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async get(userId: string, auctionId: string): Promise<AuctionResults> {
    const { auction } = await findPublished(this.database, auctionId);
    const isOrganiser = auction.organiserId === userId;
    if (!isOrganiser && !(await findParticipant(this.database, userId, auction))) {
      const message = 'Only people who joined can see their result';
      throw new ApiError(HttpStatus.FORBIDDEN, 'NOT_A_PARTICIPANT', message);
    }
    if (auction.status !== 'completed') {
      return { final: false, winningBid: null, results: [], contact: null };
    }

    const everyone = await this.database
      .select({ result: results, number: participants.number, userId: participants.userId })
      .from(results)
      .innerJoin(items, eq(items.id, results.itemId))
      .innerJoin(participants, eq(participants.id, results.participantId))
      .where(eq(items.auctionId, auctionId))
      .orderBy(asc(participants.number));
    const winner = everyone.find(({ result }) => result.outcome === 'won');
    const shown = isOrganiser ? everyone : everyone.filter((row) => row.userId === userId);

    // Only the organiser and the winner may contact each other (FR-RES-06).
    const contactId = isOrganiser
      ? winner?.userId
      : winner?.userId === userId
        ? auction.organiserId
        : undefined;
    return {
      final: true,
      winningBid: winner?.result.price ?? null,
      results: shown.map(({ result, number }) =>
        resultSchema.parse({
          bidder: aliasOf(number),
          outcome: result.outcome,
          code: result.reasonCode,
        }),
      ),
      contact: contactId ? await this.contact(contactId) : null,
    };
  }

  private async contact(userId: string): Promise<AuctionResults['contact']> {
    const [user] = await this.database
      .select({ name: users.displayName, email: users.email })
      .from(users)
      .where(eq(users.id, userId));
    return user ?? null;
  }
}
