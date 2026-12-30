import { randomUUID } from 'node:crypto';
import { MAX_PHOTOS, type OwnAuction } from '@auction/contracts';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { eq, max, min } from 'drizzle-orm';
import { AuctionsService, type OwnRow } from '../auctions/auctions.service.js';
import type { Transaction } from '../database/record-event.js';
import { auctions, itemImages, items } from '../database/schema.js';
import { ApiError } from '../http/api-error.js';
import type { Database } from '../infrastructure/database.js';
import { RateLimiter } from '../infrastructure/rate-limiter.js';
import { DATABASE } from '../infrastructure/tokens.js';
import { PhotoFiles } from './photo-files.js';
import { processPhoto } from './process-photo.js';

/** Drawing photos is the heaviest work the API does. */
export const UPLOAD_LIMIT = { name: 'photo-upload', max: 100, windowSeconds: 3600 };

@Injectable()
export class PhotosService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(AuctionsService) private readonly auctions: AuctionsService,
    @Inject(PhotoFiles) private readonly files: PhotoFiles,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
  ) {}

  async add(organiserId: string, auctionId: string, file: Buffer): Promise<OwnAuction> {
    // Checked before the slow work, and again below while the auction is locked.
    refuseWhenFull(await this.auctions.getOwn(organiserId, auctionId));
    if ((await this.limiter.hit(UPLOAD_LIMIT, organiserId)) > 0) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'TOO_MANY_REQUESTS',
        'You have added a lot of photos. Try again in an hour',
      );
    }

    const photo = await processPhoto(file);
    if (!photo) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'INVALID_PHOTO',
        'This file is not a JPEG, PNG or WebP photo that we can read',
      );
    }

    const id = randomUUID();
    const { width, height } = photo;
    await this.files.save(id, photo.files);
    try {
      return await this.change(organiserId, auctionId, 'photoAdded', id, async (tx, before) => {
        refuseWhenFull(before);
        const itemId = before.item.id;
        const [last] = await tx
          .select({ position: max(itemImages.position) })
          .from(itemImages)
          .where(eq(itemImages.itemId, itemId));
        const position = (last?.position ?? 0) + 1;
        await tx.insert(itemImages).values({ id, itemId, position, width, height });
      });
    } catch (error) {
      await this.files.remove(id);
      throw error;
    }
  }

  async remove(organiserId: string, auctionId: string, id: string): Promise<OwnAuction> {
    const after = await this.change(
      organiserId,
      auctionId,
      'photoRemoved',
      id,
      async (tx, before) => {
        mustHave(before, id);
        await tx.delete(itemImages).where(eq(itemImages.id, id));
      },
    );
    // Only once the change is saved, because deleting a file cannot be undone.
    await this.files.remove(id);
    return after;
  }

  /** The first photo is the one shown in lists. */
  moveFirst(organiserId: string, auctionId: string, id: string): Promise<OwnAuction> {
    return this.change(organiserId, auctionId, 'photoMovedFirst', id, async (tx, before) => {
      mustHave(before, id);
      const [first] = await tx
        .select({ position: min(itemImages.position) })
        .from(itemImages)
        .where(eq(itemImages.itemId, before.item.id));
      const position = (first?.position ?? 0) - 1;
      await tx.update(itemImages).set({ position }).where(eq(itemImages.id, id));
    });
  }

  /** Photos of a draft are only for its organiser. Everyone else's answer is "not found". */
  async mayView(userId: string | undefined, id: string): Promise<boolean> {
    const [found] = await this.database
      .select({ status: auctions.status, organiserId: auctions.organiserId })
      .from(itemImages)
      .innerJoin(items, eq(items.id, itemImages.itemId))
      .innerJoin(auctions, eq(auctions.id, items.auctionId))
      .where(eq(itemImages.id, id));
    return found !== undefined && (found.status !== 'draft' || found.organiserId === userId);
  }

  private change(
    organiserId: string,
    auctionId: string,
    what: string,
    photoId: string,
    apply: (tx: Transaction, before: OwnRow) => Promise<void>,
  ): Promise<OwnAuction> {
    return this.auctions.edit(organiserId, auctionId, { [what]: photoId }, apply);
  }
}

function refuseWhenFull({ photos }: { photos: unknown[] }): void {
  if (photos.length < MAX_PHOTOS) return;
  throw new ApiError(
    HttpStatus.CONFLICT,
    'TOO_MANY_PHOTOS',
    `An auction can have at most ${MAX_PHOTOS} photos`,
  );
}

function mustHave({ photos }: OwnRow, id: string): void {
  if (photos.some((photo) => photo.id === id)) return;
  throw new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Photo not found');
}
