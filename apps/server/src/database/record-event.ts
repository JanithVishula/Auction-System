import type { Database } from '../infrastructure/database.js';
import { auditEvents } from './schema.js';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

type EventType =
  | 'published'
  | 'changed'
  | 'cancelled'
  | 'joined'
  | 'bidAccepted'
  | 'bidRejected'
  | 'opened'
  | 'completed';

/** Adds to an auction's permanent history, in the same transaction as the change itself. */
export async function recordEvent(
  tx: Transaction,
  auctionId: string,
  /** Null means the platform itself. */
  actorId: string | null,
  createdAt: Date,
  type: EventType,
  data: object,
): Promise<void> {
  await tx.insert(auditEvents).values({ auctionId, actorId, createdAt, type, data });
}
