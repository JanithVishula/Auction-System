import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { HealthModule } from './health/health.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';

@Module({
  imports: [InfrastructureModule, HealthModule],
  controllers: [HealthController],
})
export class ApiModule {}
