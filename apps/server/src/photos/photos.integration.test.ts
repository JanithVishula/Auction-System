import { existsSync, readdirSync, rmSync } from 'node:fs';
import {
  auctionPageSchema,
  MAX_PHOTO_MB,
  MAX_PHOTOS,
  ownAuctionSchema,
  publicAuctionSchema,
  type OwnAuction,
} from '@auction/contracts';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { auctions, auditEvents, itemImages } from '../database/schema.js';
import { failure, startTestApi, type TestApi } from '../testing/test-api.js';
import { PhotoFiles } from './photo-files.js';

let api: TestApi;
let folder: string;
let ann: string;
let ben: string;
let picture: Buffer;

beforeAll(async () => {
  api = await startTestApi();
  folder = api.app.get(PhotoFiles).folder;
  [ann, ben] = await Promise.all([
    api.signedIn('ann@example.com'),
    api.signedIn('ben@example.com'),
  ]);
  const plain = sharp({ create: { width: 40, height: 30, channels: 3, background: '#ffb71b' } });
  picture = await plain.jpeg().toBuffer();
});
afterAll(() => api.close());
beforeEach(async () => {
  await api.clearAuctions();
  expect(folder).toContain('auction-test-photos');
  rmSync(folder, { recursive: true, force: true });
});

const filesOnDisk = () => (existsSync(folder) ? readdirSync(folder) : []);

async function newDraft(): Promise<OwnAuction> {
  return ownAuctionSchema.parse((await api.send('POST', '/auctions', ann, { title: 'Car' })).body);
}

function upload(id: string, file: Buffer | null = picture, cookie = ann) {
  const form = new FormData();
  // The name tries to escape the folder, and the type is a lie. Neither is used.
  const blob = file && new Blob([new Uint8Array(file)], { type: 'text/html' });
  if (blob) form.append('photo', blob, '../../evil.html');
  return api.send('POST', `/auctions/${id}/photos`, cookie, form);
}

const photosIn = (reply: { body: unknown }) => ownAuctionSchema.parse(reply.body).photos;

async function view(id: string, size = 'large', cookie = '') {
  const response = await fetch(`${api.base}/photos/${id}/${size}`, { headers: { cookie } });
  return { status: response.status, response };
}

/** Skips the publishing checks, which have their own tests. */
const setStatus = (id: string, status: 'scheduled' | 'open', startsInHours: number) =>
  api.database
    .update(auctions)
    .set({
      status,
      startAt: new Date(Date.now() + startsInHours * 3_600_000),
      endAt: new Date(Date.now() + 9 * 3_600_000),
    })
    .where(eq(auctions.id, id));

it('adds, reorders and removes photos', async () => {
  const { id } = await newDraft();
  const added = [await upload(id), await upload(id), await upload(id)];
  expect(added.map((reply) => reply.status)).toEqual([201, 201, 201]);
  const [a, b, c] = photosIn(added[2] ?? { body: null });
  expect(a).toMatchObject({ width: 40, height: 30 });
  expect(filesOnDisk()).toHaveLength(6);

  const moved = await api.send('POST', `/auctions/${id}/photos/${c?.id}/first`, ann);
  expect(photosIn(moved)).toEqual([c, a, b]);
  const removed = await api.send('DELETE', `/auctions/${id}/photos/${a?.id}`, ann);
  expect(photosIn(removed)).toEqual([c, b]);
  expect(filesOnDisk().some((name) => name.includes(a?.id ?? ''))).toBe(false);
  expect(filesOnDisk()).toHaveLength(4);
  expect(photosIn(await upload(id)).slice(0, 2)).toEqual([c, b]);
});

it('shows photos of a draft only to its organiser', async () => {
  const { id } = await newDraft();
  const photo = photosIn(await upload(id))[0]?.id ?? '';
  expect((await view(photo, 'large', ann)).status).toBe(200);
  expect((await view(photo, 'large', ben)).status).toBe(404);
  expect((await view(photo)).status).toBe(404);

  const rules = (await newDraft()).rules;
  const complete = { ...rules, format: { ...rules.format, startPrice: 100, minIncrease: 10 } };
  await api.send('PATCH', `/auctions/${id}`, ann, { rules: complete });
  await setStatus(id, 'open', -1);
  const { status, response } = await view(photo, 'small');
  expect(status).toBe(200);
  expect(response.headers.get('content-type')).toBe('image/webp');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('cache-control')).toContain('private');
  const image = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  expect(image.format).toBe('webp');

  const page = publicAuctionSchema.parse((await api.send('GET', `/auctions/${id}`)).body);
  expect(page.photos.map((item) => item.id)).toEqual([photo]);
  const list = auctionPageSchema.parse((await api.send('GET', '/auctions')).body);
  expect(list.auctions[0]?.photo?.id).toBe(photo);
});

it('refuses files that are not photos, or are too large', async () => {
  const { id } = await newDraft();
  expect(await upload(id, Buffer.from('<script>'))).toMatchObject(failure(400, 'INVALID_PHOTO'));
  expect(await upload(id, null)).toMatchObject(failure(400, 'INVALID_PHOTO'));
  const large = Buffer.concat([picture, Buffer.alloc(MAX_PHOTO_MB * 1024 * 1024)]);
  expect(await upload(id, large)).toMatchObject(failure(413, 'PHOTO_TOO_LARGE'));
  expect(filesOnDisk()).toEqual([]);
  expect(await api.database.select().from(itemImages)).toEqual([]);
});

it('never keeps more than the allowed number, even with uploads at the same moment', async () => {
  const { id } = await newDraft();
  for (let i = 0; i < MAX_PHOTOS - 1; i++) await upload(id);
  const replies = await Promise.all([upload(id), upload(id), upload(id)]);
  expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409, 409]);
  expect(await api.database.select().from(itemImages)).toHaveLength(MAX_PHOTOS);
  expect(filesOnDisk()).toHaveLength(MAX_PHOTOS * 2);
});

it('is only for the organiser, and only until bidding opens', async () => {
  const { id } = await newDraft();
  const other = await newDraft();
  const photo = photosIn(await upload(id))[0]?.id ?? '';
  const change = (auction: string, cookie: string) =>
    Promise.all([
      upload(auction, picture, cookie),
      api.send('POST', `/auctions/${auction}/photos/${photo}/first`, cookie),
      api.send('DELETE', `/auctions/${auction}/photos/${photo}`, cookie),
    ]);
  for (const reply of await change(id, '')) {
    expect(reply).toMatchObject(failure(401, 'SIGN_IN_REQUIRED'));
  }
  for (const reply of await change(id, ben)) {
    expect(reply).toMatchObject(failure(404, 'NOT_FOUND'));
  }
  // A photo can only be reached through its own auction.
  for (const reply of (await change(other.id, ann)).slice(1)) {
    expect(reply).toMatchObject(failure(404, 'NOT_FOUND'));
  }

  await setStatus(id, 'open', -1);
  for (const reply of await change(id, ann)) {
    expect(reply).toMatchObject(failure(409, 'AUCTION_LOCKED'));
  }
  expect((await view(photo)).status).toBe(200);

  await setStatus(id, 'scheduled', 1);
  expect((await upload(id)).status).toBe(201);
  const [event] = await api.database.select().from(auditEvents);
  expect(event).toMatchObject({ type: 'changed' });
  expect(event?.data).toHaveProperty('photoAdded');
});

it('answers "not found" for unknown photos and odd addresses', async () => {
  for (const id of [crypto.randomUUID(), 'nonsense', '..%2F..%2F.env']) {
    expect((await view(id)).status).toBe(404);
  }
  expect((await view(crypto.randomUUID(), 'huge')).status).toBe(400);
});
