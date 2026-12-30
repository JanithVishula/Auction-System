import { setTimeout as sleep } from 'node:timers/promises';
import type { QueueOptions } from 'bullmq';
import type { Config } from '../config.js';
import type { Email } from '../email/email.js';

/** Every background queue, with the data its jobs carry. */
export interface QueueData {
  email: Email;
}

export type QueueName = keyof QueueData;

export function queueConnection(config: Config): QueueOptions['connection'] {
  return { host: config.REDIS_HOST, port: config.REDIS_PORT, db: config.REDIS_DB };
}

/**
 * Closes a queue or worker, waiting at most five seconds. Without a limit, closing would
 * wait for as long as Redis is down. BullMQ runs an unfinished job again later.
 */
export async function closeQueue(queue: { close(): Promise<void> }): Promise<void> {
  await Promise.race([queue.close(), sleep(5000, undefined, { ref: false })]);
}
