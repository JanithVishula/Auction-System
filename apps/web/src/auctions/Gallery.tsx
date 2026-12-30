import { photoUrl, type Photo } from '@auction/contracts';
import { useState } from 'react';

/** One large photo, with small ones below to choose from. */
export function Gallery({ photos, title }: { photos: Photo[]; title: string }) {
  const [chosen, setChosen] = useState(0);
  const index = Math.min(chosen, photos.length - 1);
  const photo = photos[index];
  if (!photo) return null;

  return (
    <div className="space-y-3">
      <img
        src={photoUrl(photo, 'large')}
        alt={photos.length > 1 ? `${title}, photo ${index + 1} of ${photos.length}` : title}
        width={photo.width}
        height={photo.height}
        className="max-h-[32rem] w-full rounded-lg bg-wash object-contain"
      />
      {photos.length > 1 && (
        <ul className="flex flex-wrap gap-3">
          {photos.map((small, position) => (
            <li key={small.id}>
              <button
                type="button"
                aria-label={`Show photo ${position + 1}`}
                aria-pressed={position === index}
                className="block overflow-hidden rounded-lg border-4 border-transparent aria-pressed:border-ink"
                onClick={() => setChosen(position)}
              >
                <img
                  src={photoUrl(small, 'small')}
                  alt=""
                  className="h-16 w-20 bg-wash object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
