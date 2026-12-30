import type { Database } from '../infrastructure/database.js';
import { auditEvents } from './schema.js';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Adds to an auction's permanent history, in the same transaction as the change itself. */
export async function recordEvent(
  tx: Transaction,
  auctionId: string,
  actorId: string,
  createdAt: Date,
  type: 'published' | 'changed' | 'cancelled' | 'joined' | 'bidAccepted' | 'bidRejected',
  data: object,
): Promise<void> {
  await tx.insert(auditEvents).values({ auctionId, actorId, createdAt, type, data });
}
