import {
  cancelAuctionSchema,
  createAuctionSchema,
  updateAuctionSchema,
  type AuctionCheck,
  type CancelAuction,
  type CreateAuction,
  type OwnAuction,
  type OwnAuctionSummary,
  type UpdateAuction,
} from '@auction/contracts';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, SignedInGuard, type User } from '../auth/signed-in.guard.js';
import { ApiError } from '../http/api-error.js';
import { IdPipe, InputPipe } from '../http/pipes.js';
import { AuctionsService } from './auctions.service.js';

/** What organisers do with their own auctions. */
@Controller()
@UseGuards(SignedInGuard)
export class AuctionsController {
  constructor(@Inject(AuctionsService) private readonly auctions: AuctionsService) {}

  @Post('auctions')
  create(
    @CurrentUser() user: User,
    @Body(new InputPipe(createAuctionSchema)) body: CreateAuction,
  ): Promise<OwnAuction> {
    if (!user.emailVerified) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'EMAIL_NOT_CONFIRMED',
        'Confirm your email address before creating an auction',
      );
    }
    return this.auctions.create(user.id, body);
  }

  @Patch('auctions/:id')
  update(
    @CurrentUser() user: User,
    @Param('id', new IdPipe()) id: string,
    @Body(new InputPipe(updateAuctionSchema)) body: UpdateAuction,
  ): Promise<OwnAuction> {
    return this.auctions.update(user.id, id, body);
  }

  @Get('auctions/:id/check')
  check(@CurrentUser() user: User, @Param('id', new IdPipe()) id: string): Promise<AuctionCheck> {
    return this.auctions.check(user.id, id);
  }

  @Post('auctions/:id/publish')
  @HttpCode(HttpStatus.OK)
  publish(@CurrentUser() user: User, @Param('id', new IdPipe()) id: string): Promise<OwnAuction> {
    return this.auctions.publish(user.id, id);
  }

  @Post('auctions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: User,
    @Param('id', new IdPipe()) id: string,
    @Body(new InputPipe(cancelAuctionSchema)) body: CancelAuction,
  ): Promise<OwnAuction> {
    return this.auctions.cancel(user.id, id, body);
  }

  @Get('me/auctions')
  list(@CurrentUser() user: User): Promise<OwnAuctionSummary[]> {
    return this.auctions.listOwn(user.id);
  }

  @Get('me/auctions/:id')
  get(@CurrentUser() user: User, @Param('id', new IdPipe()) id: string): Promise<OwnAuction> {
    return this.auctions.getOwn(user.id, id);
  }
}
