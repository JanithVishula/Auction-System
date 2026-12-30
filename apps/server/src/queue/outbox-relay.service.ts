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
import { EverySecond } from '../infrastructure/every-second.js';
import { CONFIG, DATABASE } from '../infrastructure/tokens.js';
import { closeQueue, queueConnection, type QueueName } from './queues.js';

const BATCH_SIZE = 100;

const HOUR = 60 * 60;
const DAY = 24 * HOUR;

/** Copies saved jobs from PostgreSQL to Redis once a second. */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly loop = new EverySecond('Copying jobs', new Logger('Outbox'), () =>
    this.copyJobs(),
  );
  private readonly queues: Record<QueueName, Queue>;

  constructor(
    @Inject(CONFIG) config: Config,
    @Inject(DATABASE) private readonly database: Database,
  ) {
    this.queues = { email: this.createQueue('email', config) };
  }

  onApplicationBootstrap(): void {
    this.loop.start();
  }

  async onApplicationShutdown(): Promise<void> {
    // Not awaited, because a round could wait for as long as Redis is down.
    void this.loop.stop();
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

  /** Returns whether more jobs may be waiting. */
  private async copyJobs(): Promise<boolean> {
    const events = await this.database
      .select()
      .from(outboxEvents)
      .where(isNull(outboxEvents.sentAt))
      .orderBy(asc(outboxEvents.createdAt))
      .limit(BATCH_SIZE);
    if (events.length === 0) return false;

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
    return events.length === BATCH_SIZE;
  }
}
