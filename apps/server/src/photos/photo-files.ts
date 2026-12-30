import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PHOTO_SIZES, type PhotoSize } from '@auction/contracts';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Config } from '../config.js';
import { CONFIG } from '../infrastructure/tokens.js';

/** Keeps photos in a folder. File names come from our own IDs, never from the uploader. */
@Injectable()
export class PhotoFiles {
  private readonly logger = new Logger('PhotoFiles');
  readonly folder: string;

  constructor(@Inject(CONFIG) config: Config) {
    this.folder = resolve(config.UPLOADS_DIR);
  }

  nameOf(id: string, size: PhotoSize): string {
    return `${id}-${size}.webp`;
  }

  async save(id: string, files: Record<PhotoSize, Buffer>): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    await Promise.all(PHOTO_SIZES.map((size) => writeFile(this.path(id, size), files[size])));
  }

  /** A leftover file wastes a little space but harms nothing, so a problem is only logged. */
  async remove(id: string): Promise<void> {
    try {
      await Promise.all(PHOTO_SIZES.map((size) => rm(this.path(id, size), { force: true })));
    } catch (error) {
      this.logger.warn(`Photo ${id} was not deleted: ${String(error)}`);
    }
  }

  private path(id: string, size: PhotoSize): string {
    return resolve(this.folder, this.nameOf(id, size));
  }
}
