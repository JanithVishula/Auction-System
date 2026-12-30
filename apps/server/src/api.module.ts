import { Module } from '@nestjs/common';
import { AuctionsModule } from './auctions/auctions.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BiddingModule } from './bidding/bidding.module.js';
import { HealthController } from './health/health.controller.js';
import { HealthModule } from './health/health.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { PhotosModule } from './photos/photos.module.js';

@Module({
  imports: [
    InfrastructureModule,
    AuthModule,
    HealthModule,
    AuctionsModule,
    BiddingModule,
    PhotosModule,
  ],
  controllers: [HealthController],
})
export class ApiModule {}
