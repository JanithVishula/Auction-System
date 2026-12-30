import {
  MAX_PHOTO_MB,
  MAX_PHOTOS,
  ownAuctionSchema,
  photoUrl,
  type OwnAuction,
} from '@auction/contracts';
import { useId, useRef, useState } from 'react';
import { request } from '../api.js';
import { Problem } from '../components/controls.js';

interface PhotosEditorProps {
  auction: OwnAuction;
  onSaved: (auction: OwnAuction) => void;
}

const LINK_BUTTON = 'min-h-11 text-left font-semibold underline underline-offset-4';

/** Adds and arranges photos. Each change is saved at once, apart from the form. */
export function PhotosEditor({ auction, onSaved }: PhotosEditorProps) {
  const { photos } = auction;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const path = `/auctions/${auction.id}/photos`;

  async function add(files: File[]) {
    const found: string[] = [];
    let added = 0;
    setBusy(true);
    setProblems([]);
    // One at a time, so that they keep the chosen order.
    for (const [index, file] of files.entries()) {
      setStatus(`Adding ${index + 1} of ${files.length}...`);
      if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
        found.push(`${file.name}: Choose a photo of at most ${MAX_PHOTO_MB} MB.`);
        continue;
      }
      const body = new FormData();
      body.append('photo', file);
      const result = await request(ownAuctionSchema, path, { method: 'POST', body });
      if (result.ok) {
        added++;
        onSaved(result.data);
      } else {
        found.push(`${file.name}: ${result.message}`);
      }
    }
    setStatus(added > 0 ? `Added ${added} ${added === 1 ? 'photo' : 'photos'}` : '');
    setProblems(found);
    setBusy(false);
  }

  async function change(method: string, rest: string, done: string) {
    if (busy) return;
    setBusy(true);
    setProblems([]);
    const result = await request(ownAuctionSchema, `${path}/${rest}`, { method });
    if (result.ok) {
      onSaved(result.data);
      setStatus(done);
      // The button that was pressed is gone now.
      input.current?.focus();
    } else {
      setProblems([result.message]);
    }
    setBusy(false);
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-4">
      <h2 id={`${id}-heading`} className="text-xl font-bold">
        Photos
      </h2>
      <div>
        <label htmlFor={id} className="font-semibold">
          Add photos
        </label>
        <p id={`${id}-hint`} className="text-ink-soft">
          Up to {MAX_PHOTOS} JPEG, PNG or WebP photos of at most {MAX_PHOTO_MB} MB each. They are
          saved straight away, without hidden data such as where they were taken.
        </p>
        <input
          ref={input}
          id={id}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          aria-describedby={`${id}-hint`}
          aria-disabled={busy}
          className="mt-1.5 w-full rounded-lg border border-edge p-2 file:mr-4 file:min-h-10 file:rounded-md file:border-0 file:bg-wash file:px-4 file:font-semibold aria-disabled:opacity-60"
          onClick={(event) => {
            if (busy) event.preventDefault();
          }}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            // Lets the same file be chosen again.
            event.target.value = '';
            if (files.length > 0 && !busy) void add(files);
          }}
        />
      </div>
      <p role="status">{status}</p>
      <Problem>
        {problems.length > 0 &&
          problems.map((problem) => (
            <span key={problem} className="block wrap-anywhere">
              {problem}
            </span>
          ))}
      </Problem>
      {photos.length > 0 && (
        <ol className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
          {photos.map((photo, index) => (
            <li key={photo.id} className="flex flex-col">
              <img
                src={photoUrl(photo, 'small')}
                alt={`Photo ${index + 1}`}
                className="aspect-4/3 w-full rounded-lg bg-wash object-cover"
              />
              {index === 0 ? (
                <p className="flex min-h-11 items-center text-ink-soft">Main photo</p>
              ) : (
                <button
                  type="button"
                  className={LINK_BUTTON}
                  aria-label={`Make main photo: photo ${index + 1}`}
                  onClick={() => void change('POST', `${photo.id}/first`, 'Main photo changed')}
                >
                  Make main photo
                </button>
              )}
              <button
                type="button"
                className={LINK_BUTTON}
                aria-label={`Remove photo ${index + 1}`}
                onClick={() => void change('DELETE', photo.id, 'Photo removed')}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
