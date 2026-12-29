import { outboxEvents } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';
import type { QueueData, QueueName } from './queues.js';

/**
 * Saves a background job in PostgreSQL. The worker copies it to Redis within about a
 * second, so nothing is lost if Redis is down (docs/DESIGN.md, decision D6).
 */
export async function saveJob<Name extends QueueName>(
  database: Pick<Database, 'insert'>,
  queue: Name,
  data: QueueData[Name],
): Promise<void> {
  await database.insert(outboxEvents).values({ type: queue, data });
}
