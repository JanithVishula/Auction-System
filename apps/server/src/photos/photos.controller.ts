import { MAX_PHOTO_MB, photoSizeSchema, type OwnAuction, type PhotoSize } from '@auction/contracts';
import {
  Catch,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  PayloadTooLargeException,
  Post,
  Req,
  Res,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';
import type { Auth } from '../auth/auth.js';
import { AUTH } from '../auth/auth.module.js';
import { CurrentUser, SignedInGuard, type User } from '../auth/signed-in.guard.js';
import { ApiError } from '../http/api-error.js';
import { IdPipe, InputPipe } from '../http/pipes.js';
import { PhotoFiles } from './photo-files.js';
import { PhotosService } from './photos.service.js';

/** Gives "too large" the same shape as our other errors. */
@Catch(PayloadTooLargeException)
class TooLargeFilter implements ExceptionFilter {
  catch(_: PayloadTooLargeException, host: ArgumentsHost): void {
    const message = `Choose a photo of at most ${MAX_PHOTO_MB} MB`;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(HttpStatus.PAYLOAD_TOO_LARGE)
      .json({ code: 'PHOTO_TOO_LARGE', message, data: {} });
  }
}

@Controller('auctions/:id/photos')
@UseGuards(SignedInGuard)
export class PhotosController {
  constructor(@Inject(PhotosService) private readonly photos: PhotosService) {}

  @Post()
  @UseFilters(TooLargeFilter)
  // Stops reading as soon as the file is too large.
  @UseInterceptors(
    FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO_MB * 1024 * 1024, files: 1 } }),
  )
  add(
    @CurrentUser() user: User,
    @Param('id', new IdPipe()) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ): Promise<OwnAuction> {
    if (!file) throw new ApiError(HttpStatus.BAD_REQUEST, 'INVALID_PHOTO', 'Choose a photo');
    return this.photos.add(user.id, id, file.buffer);
  }

  @Delete(':photoId')
  remove(
    @CurrentUser() user: User,
    @Param('id', new IdPipe()) id: string,
    @Param('photoId', new IdPipe()) photoId: string,
  ): Promise<OwnAuction> {
    return this.photos.remove(user.id, id, photoId);
  }

  @Post(':photoId/first')
  @HttpCode(HttpStatus.OK)
  moveFirst(
    @CurrentUser() user: User,
    @Param('id', new IdPipe()) id: string,
    @Param('photoId', new IdPipe()) photoId: string,
  ): Promise<OwnAuction> {
    return this.photos.moveFirst(user.id, id, photoId);
  }
}

@Controller('photos')
export class PhotoFilesController {
  constructor(
    @Inject(PhotosService) private readonly photos: PhotosService,
    @Inject(PhotoFiles) private readonly files: PhotoFiles,
    @Inject(AUTH) private readonly auth: Auth,
  ) {}

  @Get(':photoId/:size')
  async view(
    @Param('photoId', new IdPipe()) id: string,
    @Param('size', new InputPipe(photoSizeSchema)) size: PhotoSize,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!(await this.photos.mayView(session?.user.id, id))) throw notFound();

    await new Promise<void>((resolve, reject) => {
      const options = {
        root: this.files.folder,
        // A photo never changes, but only this visitor's browser may keep it.
        headers: {
          'Cache-Control': 'private, max-age=86400, immutable',
          'X-Content-Type-Options': 'nosniff',
        },
        cacheControl: false,
      };
      response.sendFile(this.files.nameOf(id, size), options, (error?: Error) => {
        // After the first bytes, the visitor has simply left.
        if (error && !response.headersSent) reject(notFound());
        else resolve();
      });
    });
  }
}

const notFound = () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Photo not found');
