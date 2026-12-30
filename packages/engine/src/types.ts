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

export type Decision = { accepted: true; effects: Effect[] } | ({ accepted: false } & Rejection);
