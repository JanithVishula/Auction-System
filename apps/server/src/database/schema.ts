import type { ItemDetail } from '@auction/contracts';
import type { DraftRuleSet } from '@auction/engine';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

// Every table is defined here. After changing this file, run `npm run db:generate`
// to create a migration, then `npm run db:migrate` to apply it.

const time = (name: string) => timestamp(name, { withTimezone: true });

// uuidv7 IDs start with the time, so new rows stay close together in the index.
const id = () =>
  uuid('id')
    .primaryKey()
    .default(sql`uuidv7()`);

const createdAt = () => time('created_at').notNull().defaultNow();
const updatedAt = () => time('updated_at').notNull().defaultNow();

export const userRole = pgEnum('user_role', ['user', 'admin']);

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    displayName: text('display_name').notNull(),
    image: text('image'),
    role: userRole('role').notNull().default('user'),
    suspendedAt: time('suspended_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // Stops Ann@example.com and ann@example.com from becoming two accounts.
  (table) => [check('users_email_lowercase', sql`${table.email} = lower(${table.email})`)],
);

// The next three tables belong to Better Auth, which decides their columns.

/** One row per signed-in browser. Deleting the row signs that browser out. */
export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    expiresAt: time('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('sessions_user_id_index').on(table.userId)],
);

/** How a user signs in: a hashed password now, possibly Google later. */
export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    password: text('password'),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: time('access_token_expires_at'),
    refreshTokenExpiresAt: time('refresh_token_expires_at'),
    scope: text('scope'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('accounts_user_id_index').on(table.userId)],
);

/** Short-lived codes, such as those in password reset links. */
export const verifications = pgTable(
  'verifications',
  {
    id: id(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('verifications_identifier_index').on(table.identifier)],
);

export const auctionStatus = pgEnum('auction_status', [
  'draft',
  'scheduled',
  'open',
  'closed',
  'completed',
  'cancelled',
]);

export const auctions = pgTable(
  'auctions',
  {
    id: id(),
    organiserId: uuid('organiser_id')
      .notNull()
      .references(() => users.id),
    status: auctionStatus('status').notNull().default('draft'),
    /** Empty means that bidding starts as soon as the auction is published. */
    startAt: time('start_at'),
    endAt: time('end_at'),
    /** May be incomplete while the auction is a draft. */
    rules: jsonb('rules').$type<DraftRuleSet>().notNull(),
    cancelReason: text('cancel_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('auctions_organiser_id_index').on(table.organiserId),
    // For the clock, which looks every second. Finished auctions are left out.
    index('auctions_running_index')
      .on(table.endAt)
      .where(sql`${table.status} in ('scheduled', 'open')`),
    check(
      'auctions_published_times',
      sql`${table.status} = 'draft' or coalesce(${table.startAt} <= ${table.endAt}, false)`,
    ),
    check(
      'auctions_cancel_reason',
      sql`(${table.status} = 'cancelled') = (${table.cancelReason} is not null)`,
    ),
  ],
);

/** What people bid on. For now, every auction has exactly one item. */
export const items = pgTable(
  'items',
  {
    id: id(),
    auctionId: uuid('auction_id')
      .notNull()
      .references(() => auctions.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    details: jsonb('details')
      .$type<ItemDetail[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** The highest bid. Stored for speed; it can always be worked out again from `bids`. */
    currentPrice: bigint('current_price', { mode: 'number' }),
  },
  (table) => [index('items_auction_id_index').on(table.auctionId)],
);

/** Photos of an item. The pictures themselves are files, named after the row's ID. */
export const itemImages = pgTable(
  'item_images',
  {
    id: id(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    /** Lowest first. Numbers may be skipped or negative. */
    position: integer('position').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('item_images_item_id_index').on(table.itemId)],
);

/** People who have joined an auction. */
export const participants = pgTable(
  'participants',
  {
    id: id(),
    auctionId: uuid('auction_id')
      .notNull()
      .references(() => auctions.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    /** Shown to others as "Bidder 7", instead of a name. */
    number: integer('number').notNull(),
    joinedAt: time('joined_at').notNull(),
  },
  (table) => [
    unique('participants_one_per_user').on(table.auctionId, table.userId),
    unique('participants_number').on(table.auctionId, table.number),
  ],
);

/** Every accepted bid. A trigger in the migration refuses to change or delete rows. */
export const bids = pgTable(
  'bids',
  {
    id: id(),
    auctionId: uuid('auction_id')
      .notNull()
      .references(() => auctions.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    /** Money in its smallest unit, such as cents. Too large for a normal integer column. */
    amount: bigint('amount', { mode: 'number' }).notNull(),
    /** The exact order within the auction: 1, 2, 3 and so on. */
    seq: integer('seq').notNull(),
    /** Chosen by the browser, so that sending a bid twice does not place it twice. */
    requestId: uuid('request_id').notNull(),
    placedAt: time('placed_at').notNull(),
  },
  (table) => [
    unique('bids_order').on(table.auctionId, table.seq),
    unique('bids_request').on(table.participantId, table.requestId),
  ],
);

export const outcome = pgEnum('outcome', ['won', 'lost']);

/** How the auction ended for each person with a bid. Saved once, when it closes. */
export const results = pgTable(
  'results',
  {
    id: id(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    outcome: outcome('outcome').notNull(),
    /** What the winner pays. Empty for everyone else. */
    price: bigint('price', { mode: 'number' }),
    /** Names the rule that decided it, such as "OUTBID". */
    reasonCode: text('reason_code').notNull(),
    reasonData: jsonb('reason_data').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique('results_one_per_participant').on(table.itemId, table.participantId),
    check('results_price', sql`(${table.outcome} = 'won') = (${table.price} is not null)`),
  ],
);

/**
 * A permanent record of what happened to each published auction. A trigger in the
 * migration refuses to change or delete rows.
 */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: id(),
    auctionId: uuid('auction_id')
      .notNull()
      .references(() => auctions.id),
    /** Who did it. Empty means the platform itself. */
    actorId: uuid('actor_id').references(() => users.id),
    type: text('type').notNull(),
    data: jsonb('data').notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('audit_events_auction_id_index').on(table.auctionId)],
);

/** Jobs saved with the change that caused them, waiting to be copied to Redis. */
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: id(),
    type: text('type').notNull(),
    data: jsonb('data').notNull(),
    createdAt: createdAt(),
    sentAt: time('sent_at'),
  },
  // Covers unsent rows only, so it stays small as sent rows build up.
  (table) => [
    index('outbox_events_unsent_index')
      .on(table.createdAt)
      .where(sql`${table.sentAt} is null`),
  ],
);
