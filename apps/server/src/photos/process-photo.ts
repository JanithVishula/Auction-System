import type { PhotoSize } from '@auction/contracts';
import sharp from 'sharp';

/** Longest side in pixels. Small photos are for lists, large ones for an auction's page. */
const LONGEST_SIDE: Record<PhotoSize, number> = { small: 400, large: 1600 };

/** Stops tiny files that unpack into enormous images. Phones take photos of up to 50 MP. */
const MAX_PIXELS = 60_000_000;

export interface ProcessedPhoto {
  files: Record<PhotoSize, Buffer>;
  width: number;
  height: number;
}

/** Looks at the first bytes, because a file's name and claimed type can say anything. */
function isPhoto(file: Buffer): boolean {
  const starts = (bytes: number[]) => bytes.every((byte, index) => file[index] === byte);
  const isJpeg = starts([0xff, 0xd8, 0xff]);
  const isPng = starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const isWebp =
    file.toString('latin1', 0, 4) === 'RIFF' && file.toString('latin1', 8, 12) === 'WEBP';
  return isJpeg || isPng || isWebp;
}

/**
 * Draws the photo again as new WebP files. Only the picture itself survives: hidden data,
 * such as where it was taken, and anything else inside the file is left behind.
 * Returns null if the file is not a readable JPEG, PNG or WebP photo.
 */
export async function processPhoto(file: Buffer): Promise<ProcessedPhoto | null> {
  if (!isPhoto(file)) return null;

  const draw = (size: PhotoSize) =>
    sharp(file, { limitInputPixels: MAX_PIXELS })
      // Phones store "turn me" as hidden data, so turn the picture before that is lost.
      .autoOrient()
      .resize({
        width: LONGEST_SIDE[size],
        height: LONGEST_SIDE[size],
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });

  try {
    const large = await draw('large');
    const small = await draw('small');
    const { width, height } = large.info;
    return { files: { small: small.data, large: large.data }, width, height };
  } catch {
    return null;
  }
}
