import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuctionsController } from './auctions.controller.js';
import { AuctionsService } from './auctions.service.js';
import { PublicAuctionsController } from './public-auctions.controller.js';
import { PublicAuctionsService } from './public-auctions.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AuctionsController, PublicAuctionsController],
  providers: [AuctionsService, PublicAuctionsService],
  exports: [AuctionsService],
})
export class AuctionsModule {}
