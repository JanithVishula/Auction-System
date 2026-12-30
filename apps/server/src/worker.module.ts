import { Module } from '@nestjs/common';
import { ClockService } from './clock/clock.service.js';
import { EmailWorker } from './email/email.worker.js';
import { HealthModule } from './health/health.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { OutboxRelayService } from './queue/outbox-relay.service.js';

@Module({
  imports: [InfrastructureModule, HealthModule],
  providers: [ClockService, OutboxRelayService, EmailWorker],
})
export class WorkerModule {}
