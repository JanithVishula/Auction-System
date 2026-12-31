import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BidHistoryController, BiddingController } from './bidding.controller.js';
import { BiddingService } from './bidding.service.js';
import { ResultsService } from './results.service.js';

@Module({
  imports: [AuthModule],
  controllers: [BiddingController, BidHistoryController],
  providers: [BiddingService, ResultsService],
})
export class BiddingModule {}
