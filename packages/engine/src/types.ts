export type AuctionStatus = 'draft' | 'scheduled' | 'open' | 'closed' | 'completed' | 'cancelled';

/** A bid that was accepted earlier and still counts. Void bids are left out. */
export interface Bid {
  participantId: string;
  amount: number;
}

/** What the engine needs to know about an auction to judge a bid. */
export interface AuctionState {
  status: AuctionStatus;
  organiserId: string;
  endsAt: Date;
  bids: readonly Bid[];
}

export interface NewBid {
  amount: number;
  bidder: {
    userId: string;
    participation: 'none' | 'active' | 'removed';
  };
}

/** Why a bid was refused. The website turns the code and data into a message. */
export type Rejection =
  | { code: 'AUCTION_NOT_OPEN'; data: { status: AuctionStatus } }
  | { code: 'AUCTION_ENDED'; data: { endsAt: Date } }
  | { code: 'ORGANISER_CANNOT_BID'; data: Record<string, never> }
  | { code: 'NOT_A_PARTICIPANT'; data: Record<string, never> }
  | { code: 'INVALID_AMOUNT'; data: Record<string, never> }
  | { code: 'BID_TOO_LOW'; data: { minimum: number } }
  | { code: 'BID_ABOVE_BUY_NOW'; data: { buyNowPrice: number } };

/** A change the server must save together with an accepted bid. */
export type Effect =
  { type: 'set-price'; price: number } | { type: 'extend'; endsAt: Date } | { type: 'end-now' };

/**
 * One participant's final result. The website turns the code and data into a message.
 * Losing results are shown to participants, so they never contain the reserve price.
 */
export type Result = { participantId: string } & (
  | { outcome: 'won'; price: number; code: 'HIGHEST_BID' | 'BOUGHT_NOW' }
  | { outcome: 'lost'; code: 'OUTBID'; data: { winningBid: number } }
  | { outcome: 'lost'; code: 'RESERVE_NOT_MET' }
);

export type Decision = { accepted: true; effects: Effect[] } | ({ accepted: false } & Rejection);
