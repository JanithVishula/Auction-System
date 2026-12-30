import type { OwnAuction, OwnAuctionSummary, Photo } from '@auction/contracts';
import { asc, inArray } from 'drizzle-orm';
import { itemImages, type auctions, type items } from '../database/schema.js';
import type { Database } from '../infrastructure/database.js';

export type AuctionRow = typeof auctions.$inferSelect;
export type ItemRow = typeof items.$inferSelect;

export const toSummary = (auction: AuctionRow, item: ItemRow): OwnAuctionSummary => ({
  id: auction.id,
  status: auction.status,
  title: item.title,
  startAt: auction.startAt?.toISOString() ?? null,
  endAt: auction.endAt?.toISOString() ?? null,
  updatedAt: auction.updatedAt.toISOString(),
});

export const toOwnAuction = (
  auction: AuctionRow,
  item: ItemRow,
  photos: readonly Photo[],
): OwnAuction => ({
  ...toSummary(auction, item),
  description: item.description,
  details: item.details,
  photos: [...photos],
  currentPrice: item.currentPrice,
  rules: auction.rules,
  cancelReason: auction.cancelReason,
});

/** The photos of each item, in order. Items without photos are left out. */
export async function loadPhotos(
  database: Pick<Database, 'select'>,
  itemIds: string[],
): Promise<Map<string, Photo[]>> {
  const byItem = new Map<string, Photo[]>();
  if (itemIds.length === 0) return byItem;
  const rows = await database
    .select()
    .from(itemImages)
    .where(inArray(itemImages.itemId, itemIds))
    .orderBy(asc(itemImages.position));
  for (const { id, itemId, width, height } of rows) {
    byItem.set(itemId, [...(byItem.get(itemId) ?? []), { id, width, height }]);
  }
  return byItem;
}
