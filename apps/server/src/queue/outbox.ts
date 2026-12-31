import { outboxEvents } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';
import type { QueueData, QueueName } from './queues.js';

/**
 * Saves one or more background jobs in PostgreSQL. The worker copies them to Redis within about a
 * second, so nothing is lost if Redis is down (docs/DESIGN.md, decision D6).
 */
export async function saveJob<Name extends QueueName>(
  database: Pick<Database, 'insert'>,
  queue: Name,
  ...data: QueueData[Name][]
): Promise<void> {
  if (data.length === 0) return;
  await database.insert(outboxEvents).values(data.map((one) => ({ type: queue, data: one })));
}
