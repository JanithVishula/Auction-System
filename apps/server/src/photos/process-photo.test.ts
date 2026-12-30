import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { processPhoto } from './process-photo.js';

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#2a1636' } });

describe('processPhoto', () => {
  test.each(['jpeg', 'png', 'webp'] as const)('reads %s and makes two WebP sizes', async (type) => {
    const photo = await processPhoto(await picture(2000, 1000).toFormat(type).toBuffer());
    expect(photo).toMatchObject({ width: 1600, height: 800 });
    const small = await sharp(photo?.files.small).metadata();
    expect(small).toMatchObject({ format: 'webp', width: 400, height: 200 });
  });

  test('never enlarges a small photo', async () => {
    const photo = await processPhoto(await picture(300, 200).png().toBuffer());
    expect(photo).toMatchObject({ width: 300, height: 200 });
  });

  test('turns a phone photo upright and removes its hidden data', async () => {
    const original = await picture(200, 100)
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExifMerge({
        IFD0: { Model: 'SecretPhone' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '6/1 55/1 0/1' },
      })
      .toBuffer();
    const before = await sharp(original).metadata();
    expect(before.orientation).toBe(6);
    expect(original.includes('SecretPhone')).toBe(true);

    const photo = await processPhoto(original);
    expect(photo).toMatchObject({ width: 100, height: 200 });
    for (const file of Object.values(photo?.files ?? {})) {
      const { exif, xmp, iptc } = await sharp(file).metadata();
      expect([exif, xmp, iptc]).toEqual([undefined, undefined, undefined]);
      expect(file.includes('SecretPhone')).toBe(false);
    }
  });

  test('refuses everything else', async () => {
    const jpeg = await picture(500, 500).jpeg().toBuffer();
    const files = {
      empty: Buffer.alloc(0),
      text: Buffer.from('hello'),
      svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"></svg>'),
      gif: await picture(9, 9).gif().toBuffer(),
      onlyTheFirstBytes: jpeg.subarray(0, 20),
      cutShort: jpeg.subarray(0, jpeg.length / 2),
      tooManyPixels: await picture(10_000, 6001).png().toBuffer(),
    };
    for (const [name, file] of Object.entries(files)) {
      expect(await processPhoto(file), name).toBeNull();
    }
  });
});
