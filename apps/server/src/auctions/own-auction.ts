import type { OwnAuction, OwnAuctionSummary } from '@auction/contracts';
import type { auctions, items } from '../database/schema.js';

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

export const toOwnAuction = (auction: AuctionRow, item: ItemRow): OwnAuction => ({
  ...toSummary(auction, item),
  description: item.description,
  details: item.details,
  rules: auction.rules,
  cancelReason: auction.cancelReason,
});
