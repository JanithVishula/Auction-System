import { z } from 'zod';

export const MAX_PHOTOS = 10;
export const MAX_PHOTO_MB = 10;

export const PHOTO_SIZES = ['small', 'large'] as const;

export const photoSizeSchema = z.enum(PHOTO_SIZES);

export type PhotoSize = z.infer<typeof photoSizeSchema>;

/** The width and height let a page keep the right space free while the photo loads. */
export const photoSchema = z.object({
  id: z.uuid(),
  width: z.number(),
  height: z.number(),
});

export type Photo = z.infer<typeof photoSchema>;

export const photoUrl = ({ id }: Photo, size: PhotoSize) => `/api/photos/${id}/${size}`;
