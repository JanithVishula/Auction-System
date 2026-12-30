import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { outboxEvents } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';
import { DATABASE } from '../infrastructure/tokens.js';
import { saveJob } from '../queue/outbox.js';
import { deleteEmailsTo, emailsTo } from '../testing/mailpit.js';
import { WorkerModule } from '../worker.module.js';

const to = `${randomUUID()}@example.com`;
let worker: INestApplicationContext;
let database: Database;

beforeAll(async () => {
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: ['error'] });
  database = worker.get(DATABASE);
});

afterAll(async () => {
  await deleteEmailsTo(to);
  await worker.close();
});

describe('the outbox and email queue', () => {
  it('delivers a saved email once, even if the job is copied twice', async () => {
    const url = 'http://localhost:5173/sign-in';
    await saveJob(database, 'email', { template: 'already-registered', to, url });
    await vi.waitFor(async () => expect(await emailsTo(to)).toHaveLength(1), {
      timeout: 10_000,
      interval: 200,
    });
    expect((await emailsTo(to))[0]?.text).toContain(url);

    // As if the worker had stopped just before marking the job as sent.
    await database.update(outboxEvents).set({ sentAt: null });
    await vi.waitFor(
      async () => {
        const [event] = await database
          .select()
          .from(outboxEvents)
          .where(eq(outboxEvents.type, 'email'));
        expect(event?.sentAt).not.toBeNull();
      },
      { timeout: 10_000, interval: 200 },
    );
    await sleep(1000);
    expect(await emailsTo(to)).toHaveLength(1);
  });
});
