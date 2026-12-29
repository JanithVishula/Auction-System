import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Worker, type Job } from 'bullmq';
import { createTransport } from 'nodemailer';
import type { Config } from '../config.js';
import { CONFIG } from '../infrastructure/tokens.js';
import { closeQueue, queueConnection } from '../queue/queues.js';
import { emailSchema, renderEmail } from './email.js';

/** Takes email jobs from Redis and sends them. A job that throws is tried again later. */
@Injectable()
export class EmailWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Email');
  private readonly transport;
  private worker?: Worker;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    this.transport = createTransport({
      host: config.SMTP_HOST,
      port: config.MAILPIT_SMTP_PORT,
      secure: false,
      connectionTimeout: 5000,
      socketTimeout: 10_000,
    });
  }

  onApplicationBootstrap(): void {
    this.worker = new Worker('email', (job) => this.send(job), {
      connection: queueConnection(this.config),
      concurrency: 5,
    });
    // Log the job ID only: the address and link are private.
    this.worker.on('completed', (job) => this.logger.log(`Sent ${job.id}`));
    this.worker.on('failed', (job, error) =>
      this.logger.warn(`Try ${job?.attemptsMade} of ${job?.id} failed: ${error.message}`),
    );
    // The Infrastructure module already reports when Redis goes down and comes back.
    this.worker.on('error', () => undefined);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.worker) await closeQueue(this.worker);
    this.transport.close();
  }

  private async send(job: Job): Promise<void> {
    const email = emailSchema.parse(job.data);
    await this.transport.sendMail({
      from: this.config.EMAIL_FROM,
      to: email.to,
      ...renderEmail(email),
    });
  }
}
