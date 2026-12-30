import {
  browseAuctionsSchema,
  type AuctionPage,
  type BrowseAuctions,
  type PublicAuction,
} from '@auction/contracts';
import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { IdPipe, InputPipe } from '../http/pipes.js';
import { PublicAuctionsService } from './public-auctions.service.js';

@Controller('auctions')
export class PublicAuctionsController {
  constructor(@Inject(PublicAuctionsService) private readonly auctions: PublicAuctionsService) {}

  @Get()
  browse(@Query(new InputPipe(browseAuctionsSchema)) query: BrowseAuctions): Promise<AuctionPage> {
    return this.auctions.browse(query);
  }

  @Get(':id')
  get(@Param('id', new IdPipe()) id: string): Promise<PublicAuction> {
    return this.auctions.get(id);
  }
}
