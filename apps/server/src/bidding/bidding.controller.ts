import {
  placeBidSchema,
  type AuctionResults,
  type Bid,
  type BidHistory,
  type Participation,
  type PlaceBid,
} from '@auction/contracts';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  CurrentUser,
  mustHaveConfirmedEmail,
  SignedInGuard,
  type User,
} from '../auth/signed-in.guard.js';
import { IdPipe, InputPipe } from '../http/pipes.js';
import { BiddingService } from './bidding.service.js';
import { ResultsService } from './results.service.js';

@Controller('auctions/:id')
@UseGuards(SignedInGuard)
export class BiddingController {
  constructor(
    @Inject(BiddingService) private readonly bidding: BiddingService,
    @Inject(ResultsService) private readonly results: ResultsService,
  ) {}

  @Get('participation')
  participation(
    @CurrentUser() user: User,
    @Param('id', new IdPipe()) id: string,
  ): Promise<Participation> {
    return this.bidding.participation(user.id, id);
  }

  @Post('join')
  @HttpCode(HttpStatus.OK)
  join(@CurrentUser() user: User, @Param('id', new IdPipe()) id: string): Promise<Participation> {
    mustHaveConfirmedEmail(user, 'joining an auction');
    return this.bidding.join(user.id, id);
  }

  @Post('bids')
  placeBid(
    @CurrentUser() user: User,
    @Param('id', new IdPipe()) id: string,
    @Body(new InputPipe(placeBidSchema)) body: PlaceBid,
  ): Promise<Bid> {
    return this.bidding.placeBid(user.id, id, body);
  }

  @Get('results')
  getResults(
    @CurrentUser() user: User,
    @Param('id', new IdPipe()) id: string,
  ): Promise<AuctionResults> {
    return this.results.get(user.id, id);
  }
}

@Controller('auctions/:id/bids')
export class BidHistoryController {
  constructor(@Inject(BiddingService) private readonly bidding: BiddingService) {}

  @Get()
  history(@Param('id', new IdPipe()) id: string): Promise<BidHistory> {
    return this.bidding.history(id);
  }
}
