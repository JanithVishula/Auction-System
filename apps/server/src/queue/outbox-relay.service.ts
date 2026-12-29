import { setTimeout as sleep } from 'node:timers/promises';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { asc, inArray, isNull } from 'drizzle-orm';
import type { Config } from '../config.js';
import { outboxEvents } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';
import { CONFIG, DATABASE } from '../infrastructure/tokens.js';
import { closeQueue, queueConnection, type QueueName } from './queues.js';

const INTERVAL_MS = 1000;
const BATCH_SIZE = 100;

const HOUR = 60 * 60;
const DAY = 24 * HOUR;

/** Copies saved jobs from PostgreSQL to Redis once a second. */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Outbox');
  private readonly stopping = new AbortController();
  private readonly queues: Record<QueueName, Queue>;
  private failing = false;

  constructor(
    @Inject(CONFIG) config: Config,
    @Inject(DATABASE) private readonly database: Database,
  ) {
    this.queues = { email: this.createQueue('email', config) };
  }

  onApplicationBootstrap(): void {
    void this.run();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await Promise.all(Object.values(this.queues).map(closeQueue));
  }

  private createQueue(name: QueueName, config: Config): Queue {
    const queue = new Queue(name, {
      connection: queueConnection(config),
      defaultJobOptions: {
        // Waits 2, 4, 8... seconds between tries, about 17 minutes in total.
        attempts: 10,
        backoff: { type: 'exponential', delay: 2000 },
        // Finished jobs are kept for a while so that a second copy is ignored.
        removeOnComplete: { age: HOUR },
        removeOnFail: { age: 7 * DAY },
      },
    });
    // The Infrastructure module already reports when Redis goes down and comes back.
    queue.on('error', () => undefined);
    return queue;
  }

  private async run(): Promise<void> {
    const { signal } = this.stopping;
    while (!signal.aborted) {
      try {
        const copied = await this.copyJobs();
        if (this.failing) this.logger.log('Copying jobs again');
        this.failing = false;
        if (copied === BATCH_SIZE) continue;
      } catch (error) {
        if (signal.aborted) return;
        if (!this.failing) this.logger.warn(`Cannot copy jobs, retrying: ${reason(error)}`);
        this.failing = true;
      }
      await sleep(INTERVAL_MS, undefined, { signal }).catch(() => undefined);
    }
  }

  private async copyJobs(): Promise<number> {
    const events = await this.database
      .select()
      .from(outboxEvents)
      .where(isNull(outboxEvents.sentAt))
      .orderBy(asc(outboxEvents.createdAt))
      .limit(BATCH_SIZE);
    if (events.length === 0) return 0;

    // A crash before the update below copies these again. BullMQ ignores a job ID it
    // already holds, so each job still runs once.
    for (const { id, type, data } of events) {
      await this.queues[type as QueueName].add(type, data, { jobId: id });
    }
    const ids = events.map((event) => event.id);
    await this.database
      .update(outboxEvents)
      .set({ sentAt: new Date() })
      .where(inArray(outboxEvents.id, ids));
    return events.length;
  }
}

/** Drizzle's own message includes the query values, which must stay out of the logs. */
function reason(error: unknown): string {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return cause instanceof Error ? cause.message || cause.name : 'unknown error';
}
