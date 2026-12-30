import { Module } from '@nestjs/common';
import { AuctionsModule } from '../auctions/auctions.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PhotoFiles } from './photo-files.js';
import { PhotoFilesController, PhotosController } from './photos.controller.js';
import { PhotosService } from './photos.service.js';

@Module({
  imports: [AuthModule, AuctionsModule],
  controllers: [PhotosController, PhotoFilesController],
  providers: [PhotoFiles, PhotosService],
})
export class PhotosModule {}
