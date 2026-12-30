import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from '@nestjs/common';

/** Repeats some work, with a second between rounds, and keeps going after errors. */
export class EverySecond {
  private readonly stopping = new AbortController();
  private running: Promise<void> = Promise.resolve();
  private failing = false;

  /** `work` returns true when more is waiting, which starts the next round at once. */
  constructor(
    private readonly name: string,
    private readonly logger: Logger,
    private readonly work: () => Promise<boolean>,
  ) {}

  start(): void {
    this.running = this.run();
  }

  /** Resolves once the current round has finished. */
  stop(): Promise<void> {
    this.stopping.abort();
    return this.running;
  }

  private async run(): Promise<void> {
    const { signal } = this.stopping;
    while (!signal.aborted) {
      try {
        const more = await this.work();
        if (this.failing) this.logger.log(`${this.name} works again`);
        this.failing = false;
        if (more) continue;
      } catch (error) {
        if (signal.aborted) return;
        // Once, not every second.
        if (!this.failing) this.logger.warn(`${this.name} failed, retrying: ${reasonFor(error)}`);
        this.failing = true;
      }
      await sleep(1000, undefined, { signal }).catch(() => undefined);
    }
  }
}

/** Drizzle's own message includes the query values, which must stay out of the logs. */
export function reasonFor(error: unknown): string {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return cause instanceof Error ? cause.message || cause.name : 'unknown error';
}
