# Auction Platform: Design Document

| | |
|---|---|
| **Version** | 0.3 (draft for review) |
| **Date** | 2026-12-30 |
| **Based on** | [Requirements Specification](REQUIREMENTS.md), version 0.5 |
| **Setting** | Student project, run on a developer's computer. Hosting is deferred |

## 1. Overview

### 1.1 Purpose

This document describes how the platform will be built to meet the requirements. IDs such as FR-BID-02 refer to the requirements document. Release 1 (English auctions) is designed in full. Release 2 (custom rules) is designed far enough that Release 1 does not block it. Release 3 (AI assistance) is a required part of the project and a learning goal. It is outlined here and will be detailed before it is built.

### 1.2 Design principles

1. **One place decides.** Every bid, from any source, goes through the same server code. The browser never decides whether a bid is valid.
2. **Rules are data, not code.** An auction's rules are stored as settings that tested blocks interpret. The platform never runs user-written or AI-written code.
3. **The engine is pure.** Rule logic takes a state and returns a decision. It does not touch the database, network or clock, so it can be tested thoroughly and reused for practice auctions.
4. **The database is the source of truth.** Live messages and timers are conveniences. If they fail, the results are still correct.
5. **Each service has a clear job.** PostgreSQL stores the truth, and Redis moves work and messages. Losing everything in Redis must never lose a bid or change a result.

## 2. Architecture

```mermaid
flowchart LR
    Browser["Website<br/>React"]
    subgraph Server["API process (NestJS)"]
        API["HTTP API"]
        Live["Live updates<br/>Socket.IO"]
        Bidding["Bidding service"]
    end
    subgraph Worker["Worker process (NestJS)"]
        Sweep["Auction clock<br/>opens and closes auctions"]
        Jobs["Background jobs<br/>email, reminders, AI agents"]
    end
    Engine["Auction engine<br/>pure TypeScript package"]
    DB[("PostgreSQL")]
    Redis[("Redis<br/>queues, messages, rate limits")]
    Files["Image folder"]
    Mail["Mailpit<br/>test inbox"]
    AI["Ollama<br/>local model, R3"]

    Browser -->|HTTP| API
    Browser <-->|WebSocket| Live
    API --> Bidding
    Bidding --> Engine
    Sweep --> Engine
    Bidding --> DB
    Sweep --> DB
    API --> Redis
    Live <--> Redis
    Sweep --> Redis
    Redis --> Jobs
    API --> Files
    Jobs --> DB
    Jobs --> Mail
    Jobs --> AI
```

The server is a **modular monolith**: one codebase divided into modules with clear boundaries. It runs as two processes. The **API** answers users, and the **worker** does everything that should not make users wait. A slow email or AI request therefore cannot slow down bidding.

**What Redis does:**

| Job | How | If Redis stops |
|---|---|---|
| Background queues | BullMQ | Work waits in PostgreSQL and continues later |
| Live messages between processes | Socket.IO Redis adapter | Pages still refresh every 30 seconds |
| Rate limits | Counters that expire | Each process uses its own temporary counters |

Redis never stores the current price, the end time or a winner as the only copy. Bids are still accepted and auctions still close when Redis is down.

### 2.1 Technology choices

| Concern | Choice | Reason |
|---|---|---|
| Language | TypeScript | Types are shared by the website, server and engine |
| Website | React with Vite | Simple to run; most pages are private, so search-engine rendering is not needed |
| Styling | Tailwind CSS and shadcn/ui | Accessible components that can be adapted |
| Server | NestJS | Clear module structure |
| Database | PostgreSQL | Row locks, transactions and constraints protect bids |
| Database access | Drizzle ORM | Typed queries that stay close to SQL, including row locks |
| Validation | Zod | One schema checks API input, rule settings and AI output |
| Sign-in | Better Auth | Accounts are kept in our own database |
| Live updates | Socket.IO | Reconnection and per-auction rooms |
| Queues, messages, rate limits | Redis with BullMQ | Widely used; retries, delays and concurrency limits are built in |
| AI model | Ollama with an open-weight model | Free, private and runs on the developer's computer |
| Email | Mailpit | Catches all email locally; nothing is really sent |
| Tests | Vitest and Playwright | Engine and server tests; browser tests |

### 2.2 Main decisions

| # | Decision | Alternative rejected | Why |
|---|---|---|---|
| D1 | One codebase, run as an API and a worker | Microservices | Separates slow work from bidding without the extra deployment and debugging work of many services |
| D2 | Redis for queues, live messages and rate limits | A queue inside PostgreSQL, which would also work at this scale | Suits the two-process design, and learning Redis is a project goal |
| D3 | Lock the auction row for each bid | Optimistic retries | Easy to reason about. Bids in one auction queue briefly; other auctions are unaffected |
| D4 | A one-second check opens and closes auctions | A timer per auction | Survives restarts and needs no rescheduling when an end time is extended |
| D5 | Fixed rule blocks with settings | A scripting language for rules | Safe, testable and explainable |
| D6 | An outbox table between PostgreSQL and Redis | Adding jobs to Redis directly | A crash between saving a bid and queueing its email cannot lose the email |

**How the outbox works (D6).** PostgreSQL and Redis cannot share a transaction. The server therefore saves each job as a row in `outbox_events`, in the same transaction as the change that caused it. Once a second, the worker copies new rows into BullMQ and marks them as sent. Each row's ID is used as the job ID, so BullMQ ignores a second copy while it still holds the first. In rare cases an email could be sent twice, which is better than losing it.

### 2.3 Repository layout

```
apps/
  server/        NestJS code for the API and the worker
  web/           React website
packages/
  engine/        Rule blocks, bid evaluation, winner selection (no I/O). Uses no other package
  contracts/     Zod schemas and types shared by server and website. Builds on engine
docs/            Requirements and design
docker-compose.yml   PostgreSQL, Redis and Mailpit
```

The repository uses npm workspaces. `packages/engine` must not import from `apps/`, a database library or a network library. A lint rule enforces this.

### 2.4 Server modules

| Module | Responsibility |
|---|---|
| `auth` | Registration, sessions, email verification, suspension |
| `auctions` | Drafts, items, publishing, cancelling, browsing |
| `participants` | Joining, invitations, removal, fields, CSV import |
| `bidding` | The bid transaction; the only module that inserts bids |
| `clock` | Opening, closing and saving results (runs in the worker) |
| `queue` | Outbox and BullMQ queues |
| `live` | Socket connections, rooms and messages |
| `notifications` | In-app notices and email |
| `media` | Image upload and access |
| `admin` | Reports, suspension, audit view |
| `assistant` | AI agents (R3) |

## 3. Data design

### 3.1 Main entities

```mermaid
erDiagram
    USERS ||--o{ AUCTIONS : organises
    USERS ||--o{ PARTICIPANTS : "takes part as"
    AUCTIONS ||--o{ ITEMS : contains
    AUCTIONS ||--o{ INVITATIONS : sends
    AUCTIONS ||--o{ PARTICIPANTS : has
    AUCTIONS ||--o{ AUDIT_EVENTS : records
    ITEMS ||--o{ ITEM_IMAGES : shows
    ITEMS ||--o{ BIDS : receives
    PARTICIPANTS ||--o{ BIDS : places
    PARTICIPANTS ||--o{ RESULTS : receives
    ITEMS ||--o{ RESULTS : produces
```

### 3.2 Tables

Better Auth manages its own session, credential and verification tables.

| Table | Key columns | Notes |
|---|---|---|
| `users` | email, display_name, role, suspended_at | `role` is `user` or `admin` |
| `auctions` | organiser_id, status, access, link_token, start_at, end_at, rules (JSON), cancel_reason, version, tie_seed | `rules` includes the currency. It may be incomplete in a draft and is locked at opening; `audit_events` records changes after publishing. `version` increases with every visible change |
| `items` | auction_id, title, description, details (JSON), quantity, current_price | The price is stored for speed and can be recalculated from `bids` |
| `item_images` | item_id, position, width, height | Files are named after the row's ID, in a `small` and a `large` size |
| `invitations` | auction_id, email, token_hash, field_values, status | Token is stored only as a hash |
| `participants` | auction_id, user_id, number, status, joined_at | The number is given on joining, and others see it as "Bidder 7" |
| `bids` | auction_id, item_id, participant_id, amount, seq, status, request_id, placed_at | `seq` gives an exact order within the auction |
| `results` | item_id, participant_id, outcome, price, reason_code, reason_data | One row for every participant and item with a bid |
| `notifications` | user_id, type, data, read_at | |
| `reports` | auction_id, reporter_id, reason, status, resolution | |
| `audit_events` | auction_id, actor_id, type, data, created_at | Insert only |
| `outbox_events` | type, data, created_at, sent_at | Jobs waiting to be copied to Redis |

**Added in R2:** `participant_fields`, `participant_field_values` (with `source` = organiser or participant), `points_ledger`, `auto_bid_limits`, `approvals`, `rule_requests`.
**Added in R3:** `agent_runs`, `agent_steps`.

### 3.3 Data rules

- **Amounts are integers.** Money is stored in the currency's smallest unit, such as cents, and points as whole points. The API accepts integers from 1 to 1,000,000,000,000, so fractions, infinity and unsafe large numbers are refused.
- **Times are stored in UTC** and shown in the user's time zone (NFR-USA-04).
- **Bids are append-only.** A database trigger blocks deletion and any change except `status`, which is `active`, `superseded` or `void`.
- **Audit events cannot be changed.** A trigger blocks updates and deletion (FR-ADM-03).
- **Unique constraints** prevent duplicates: (`auction_id`, `user_id`) and (`auction_id`, `number`) for participants, (`participant_id`, `request_id`) for bids, and (`auction_id`, `seq`) for bid order.
- **Account deletion** replaces the name and email with an anonymous value. Bids keep only their alias. A user with an unfinished auction, or an active bid in one, must wait until it ends (FR-ACC-05).

## 4. Auction engine

### 4.1 Interface

```ts
evaluateBid(rules, state, bid, now): 
    | { accepted: true;  effects: Effect[] }
    | { accepted: false; code: string; data: object }

closeAuction(rules, bids): Result[]

checkRules(rules, items, fields): Problem[]

describeRules(rules): string[]
```

`state` contains the items, bids and participant data that the rules need. `now` is passed in, so the same input always gives the same output (NFR-REL-03). In R2, `closeAuction` also receives a `seed` for random tie-breaks.

`closeAuction` returns one result for each participant with an active bid. The caller must first check that the auction has ended.

### 4.2 How rules are structured

Every rule set fills a fixed group of slots. This prevents meaningless combinations, such as two pricing formats.

| Slot | How many | R1 | R2 |
|---|---|---|---|
| Currency | One | Money | Points |
| Format | One | English, optional "buy now" price | Sealed; optionally Dutch and reverse |
| Limits | Any number | None | Bid range, points budget, items per participant |
| Timing | Any number | Extend on late bid | |
| Winner selection | One | Highest bid, optional reserve | Several winners, win limit, manual approval |
| Price paid | One | Winning bid | Optionally second price |
| Tie-break | One if ties are possible | Not needed | Earliest bid, random with recorded seed, participant field |
| Conditions | Any number | None | Section 4.4 |

The English template fills these slots with defaults, so a car seller sees only a short form (FR-AUC-02).

Example rule set for the car sale. In R1, only the slots that offer a choice are stored: `currency`, `format`, `timing` and `winners`. The others are added in build step 8:

```json
{
  "schemaVersion": 1,
  "currency": { "type": "money", "code": "USD" },
  "format": { "type": "english", "version": 1, "startPrice": 500000, "minIncrease": 10000, "buyNowPrice": null },
  "limits": [],
  "timing": [{ "type": "extend-on-late-bid", "version": 1, "windowSeconds": 120 }],
  "winners": { "type": "highest-bid", "version": 1, "reserve": null },
  "price": { "type": "pay-bid", "version": 1 },
  "tieBreak": null,
  "conditions": []
}
```

### 4.3 Rule blocks

Each block is one folder in `packages/engine` with the same parts:

```ts
interface RuleBlock<Settings> {
  type: string;
  version: number;
  settings: ZodType<Settings>;                          // form fields and validation
  check(settings, rules): Problem[];                    // problems found before publishing
  describe(settings): string;                           // plain-language summary
  onBid?(settings, context): Reject | Effect[];
  selectWinners?(settings, context): Result[];
}
```

- **Adding a block** means adding a folder and registering it. Existing blocks do not change (NFR-MNT-01).
- **Changing behaviour** means adding a new `version`. Old versions stay in the code, so existing auctions keep their behaviour (FR-RUL-17).

**Fixed checks** are part of the engine and cannot be configured: the auction is open, the bidder is an active participant, and the bidder is not the organiser (FR-BID-04).

**Evaluation order:** fixed checks, format, limits, conditions, then timing. The first rejection is returned with its code and data. If several rules extend the end time, the latest time wins. A "buy now" bid ends the auction at once, so the timing rules are skipped (FR-BID-13).

### 4.4 Conditions (R2)

A condition has a moment, a test and one action:

```json
{
  "when": "bid",
  "if": { "all": [
    { "field": "item.tier", "op": "eq", "value": "A" },
    { "field": "participant.gpa", "op": "lt", "value": 3.0 }
  ]},
  "then": { "action": "reject", "message": "Tier A companies need a GPA of 3.0" }
}
```

| Moment | Allowed actions |
|---|---|
| `join` | Reject, award points |
| `bid` | Reject, apply a limit, extend time |
| `close` | Extend time |
| `winners` | Reject (exclude), apply a limit, break a tie |

- Tests can use `participant`, `item`, `bid` and `auction` fields with `eq`, `ne`, `lt`, `lte`, `gt`, `gte`, `in`, `all`, `any` and `not`.
- A participant must have a value for every field used in a condition before joining. Without this, a missing GPA could slip past a GPA rule.
- A `close` condition can extend an auction once only, so an auction always ends.

**Checking before publishing (FR-RUL-13).** The checker reports missing slots, invalid settings, a minimum above a maximum, limits that can never be met within the budget, unknown fields, and tests on a single field that can never be true, such as "GPA above 3.5 and below 3.0". It cannot prove that every complex combination makes sense. Practice auctions (FR-RUL-15) help find those problems.

### 4.5 Choosing winners

**English auction (R1).** The highest active bid wins if it meets the reserve. Otherwise there is no winner. Every bidder's result has a reason: `HIGHEST_BID` or `BOUGHT_NOW` for the winner, and `OUTBID` or `RESERVE_NOT_MET` for the others. The reserve amount is never part of a result. Each accepted bid must be higher than the last, so ties cannot occur.

**Several items and winners (R2).** The proposed default is *highest bid first*:

1. Sort all active bids by amount, highest first, using the tie-break for equal amounts.
2. Take each bid in turn. Award a place if the item has one left and the participant is below their win limit.
3. Record a reason for every bid: `won`, `item_full` or `win_limit_reached`.

With a limit of one place, each student receives the company they bid most on that still has a place when their bid is reached. This is a default, not a final choice: open question 2 in the requirements may call for ranked preferences instead, which would be another block in the same slot.

**Random tie-breaks** use a seed created at closing and saved with the result, so anyone can repeat the calculation.

**Manual approval (FR-RUL-16).** The auction stays Closed while the engine's result is shown as a suggestion. The organiser confirms or changes it and gives a reason for each decision. Quantities and win limits still apply.

### 4.6 Points budgets (R2)

A participant's available points are their ledger total minus their committed bids.

- **Sealed bidding:** every active bid is committed.
- **Open bidding:** only bids that are currently leading are committed, so points return when a participant is outbid.

If removing a participant would make an earlier bid lead again, but its bidder has since committed those points elsewhere, that bid is voided with the reason `insufficient_points` and the next bid is considered.

## 5. Key processes

### 5.1 Placing a bid

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Bidding service
    participant D as PostgreSQL
    participant E as Engine
    participant L as Live updates

    B->>S: Bid with amount and request ID
    S->>S: Check session, input and rate limit
    S->>D: Begin and lock auction row
    S->>D: Look up request ID
    alt Request already recorded
        D-->>S: Existing bid
        S-->>B: Return the original result
    else New request
        S->>D: Read clock, rules and state
        S->>E: evaluateBid
        alt Rejected
            S->>D: Save audit event, commit
            S-->>B: Reason and minimum bid
        else Accepted
            S->>D: Save bid, price, end time, audit event and outbox rows
            S->>D: Commit
            S-->>B: Bid accepted
            S->>L: Broadcast new price and end time
        end
    end
```

Details that matter:

- **Locking.** `SELECT ... FOR UPDATE` on the auction row makes bids in one auction run one at a time (NFR-REL-01). Closing, cancelling and removing a participant take the same lock first, which also prevents deadlocks between them.
- **Time.** The deadline is checked with PostgreSQL's `clock_timestamp()` **after** the lock is obtained. `now()` would be wrong, because it returns the time the transaction started, before any wait. A bid that arrives just before the deadline but is still waiting when it passes is refused.
- **Repeated requests.** The browser creates a request ID for each confirmed bid and reuses it when retrying (FR-BID-07). Reusing an ID with a different amount or item returns an error.
- **Buy now.** A bid of the "buy now" price moves the end time to that moment, so no later bid is accepted. The clock then closes the auction like any other.
- **Start time.** Bidding opens at the start time even if the clock has not marked the auction as open yet.
- **Confirmation.** The bidder is told "accepted" only after the commit (NFR-REL-02).
- **Sealed bids.** The audit event for a sealed bid says that a bid was made or rejected, but leaves out the amount.

### 5.2 Opening and closing

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Scheduled: publish with a future start
    Draft --> Open: publish now
    Scheduled --> Open: start time reached
    Scheduled --> Cancelled: cancelled
    Open --> Closed: end time reached
    Open --> Cancelled: cancelled
    Closed --> Completed: results final
    Closed --> Cancelled: cancelled
    Completed --> [*]
    Cancelled --> [*]
```

Once a second, the `clock` module in the worker looks for auctions whose start or end time has passed. For each one it:

1. locks the auction row and checks the state and time again, because a late bid may have extended it;
2. opens the auction, or closes it and calculates the results, moving straight on to Completed;
3. saves the results, audit event and outbox rows in the same transaction;
4. sends a live update after the commit.

The outbox rows are the emails: one for the organiser and one for each bidder. Cancelling saves an email for everyone who joined in the same way. An email contains the auction's title, the price and a link, but no other text written by users.

The step can safely run twice, because a finished auction no longer matches the search. After a restart, overdue auctions are found on the first check (NFR-REL-05). A bid is also checked against the end time directly, so a slow check never lets in a late bid (NFR-REL-04).

The clock needs only PostgreSQL, so auctions also open and close while Redis is down. An auction that cannot be processed is reported once and does not hold up the others.

With manual approval, step 2 stops at Closed. Without it, an organiser cannot cancel after the end time, because the highest bidder has already won.

### 5.3 Live updates

- The API and the worker both send messages through the Socket.IO Redis adapter, so an auction closed by the worker reaches browsers connected to the API.
- Each auction has a room. The server checks access before a connection joins it. Personal notices, such as "you were outbid", go to a room for that user only.
- Every message carries the auction's `version`. If the browser sees a gap, it reloads the current state from the API.
- The browser also reloads after reconnecting, and every 30 seconds while the page is visible. A lost message can therefore delay the display but not affect a result.
- Each response includes the server time. The countdown uses it, so a wrong computer clock does not matter.
- Live messages are built for the least-privileged viewer in the room. They contain aliases and a "reserve met" flag, but never names, email addresses or the reserve amount. For sealed auctions they contain no bid information.

### 5.4 Invitations

1. The organiser enters email addresses. Each gets a random token by email.
2. The recipient signs in or registers. The verified account email must match the invited address, so a forwarded link does not work for someone else.
3. The user accepts and becomes a participant. In R2, imported field values are copied from the invitation.

### 5.5 Removing a participant

In one transaction, the server locks the auction, marks the participant removed, voids their active bids, recalculates each item's leading bid and price, and records the reason. The new price is then broadcast (FR-PAR-06).

## 6. API

All paths start with `/api`. Request and response types live in `packages/contracts`. Sign-in routes are provided by Better Auth under `/api/auth`.

| Method and path | Purpose | Who |
|---|---|---|
| `GET /auctions` | Browse and search public auctions | Anyone |
| `POST /auctions` | Create a draft | Verified user |
| `GET /me/auctions` | List own auctions | Signed-in user |
| `GET /me/auctions/:id` | Own auction with every setting, including the reserve price | Organiser |
| `GET /auctions/:id` | Public view, without the reserve amount: details, current state and server time | Anyone with access |
| `PATCH /auctions/:id` | Edit a draft or scheduled auction | Organiser |
| `POST /auctions/:id/items` | Add an item | Organiser |
| `POST /auctions/:id/photos` | Upload a photo | Organiser |
| `DELETE /auctions/:id/photos/:photoId` | Remove a photo | Organiser |
| `POST /auctions/:id/photos/:photoId/first` | Make it the main photo | Organiser |
| `GET /photos/:id/:size` | View a photo | Anyone with access to its auction |
| `GET /auctions/:id/check` | List what must be fixed before publishing; the rule summary is added in R2 | Organiser |
| `POST /auctions/:id/publish` | Publish | Organiser |
| `POST /auctions/:id/cancel` | Cancel with a reason | Organiser, administrator |
| `POST /auctions/:id/invitations` | Invite by email | Organiser |
| `DELETE /invitations/:id` | Withdraw an invitation | Organiser |
| `POST /auctions/:id/join` | Join | Verified user with access |
| `GET /auctions/:id/participation` | Whether this user has joined, and their bidder number | Signed-in user with access |
| `POST /participants/:id/remove` | Remove with a reason | Organiser |
| `POST /auctions/:id/bids` | Place a bid | Participant |
| `GET /auctions/:id/bids` | Bid history, with aliases | Anyone with access; sealed until closing |
| `GET /auctions/:id/results` | Results allowed for this user | Organiser, participants |
| `GET /me/dashboard` | Own auctions, bids, invitations and wins | Signed-in user |
| `GET /me/notifications` | In-app notices | Signed-in user |
| `POST /auctions/:id/reports` | Report an auction | Signed-in user |
| `GET /admin/reports`, `POST /admin/reports/:id/resolve` | Handle reports | Administrator |
| `POST /admin/users/:id/suspend` | Suspend with a reason | Administrator |

Errors share one format. The website uses `code` and `data` to show a specific message (FR-BID-05):

```json
{
  "code": "BID_TOO_LOW",
  "message": "The minimum bid is now $5,100",
  "data": { "minimum": 510000 }
}
```

## 7. Website

| Page | Contents |
|---|---|
| Browse | Public auctions, search, status filter |
| Auction | Photos, details, price, countdown, bid form, history, rules |
| Create auction | Choose a template, item, price and time, access, review and publish |
| Manage auction | Participants, invitations, bids, cancel, results |
| Dashboard | Organising, bidding, invitations, won |
| Account | Name, notifications, delete account |
| Admin | Reports, users, audit records |
| Rule builder (R2) | Rule slots, conditions, summary, practice auction |

- Settings forms are generated from each block's schema, so a new block needs little or no website code.
- The bid form shows the minimum and asks for confirmation with the exact amount (FR-BID-06).
- A banner appears when the live connection is lost, and the price is marked as possibly out of date (NFR-USA-05).
- Price changes and outbid notices are announced to screen readers. Colour is never the only signal (NFR-USA-03).

## 8. Security and privacy

| Risk | Protection |
|---|---|
| Bids that skip the website | All checks run on the server; the database is not reachable from the browser |
| Seeing a private auction | Every read checks access. Without access, the server answers "not found", which does not reveal that the auction exists |
| Guessing a link-only auction | The link contains a random 128-bit token |
| Leaking sealed bids or reserves | Separate response types for each viewer; tests check that hidden fields never appear |
| Seller bidding on their own item | Blocked in the engine. A second account cannot be fully prevented, but it can be reported and suspended |
| Stolen session or forged request | HTTP-only, SameSite cookies, and an origin check on requests and socket connections |
| Password theft | Better Auth stores salted password hashes, never passwords |
| Harmful uploads | Type checked by content, 10 MB limit, image re-encoded. This also removes hidden location data from photos |
| Too many requests | Limits by user and address on sign-in, registration, bidding and AI |
| Leaked secrets | Secrets live in `.env`, which Git ignores; a sample file has placeholders only |

**Limit of sealed bidding.** The platform never shows sealed amounts before closing. Someone with direct access to the database could still read them. Preventing that would need encryption with a key held outside the platform, which is not planned.

**Contact details.** The winner's and organiser's email addresses are shown to each other only after completion, with a notice before publishing or bidding (FR-RES-06). They appear only on the website, after signing in, and never in an email.

## 9. AI assistance (R3)

The agents are a required part of the project. They are still kept separate: no other module depends on `assistant`, so bidding continues if the model is slow or stopped (FR-AI-08, NFR-AI-04).

The agents are built in three stages, each teaching one main idea:

| Stage | What is built | What it teaches |
|---|---|---|
| 1. First agent | The Rule Builder fills in the simple English auction form from a sentence | Running a local model, prompts, structured output |
| 2. Agent with tools | The Rule Builder handles custom rules, corrects its own errors and asks questions | Tool use, the agent loop, evaluation |
| 3. Multi-agent | The Rule Tester joins and the two agents work in rounds | Handing over work, limits, tracing |

The agent loop is written in this project instead of using an agent framework, because seeing how it works is a learning goal.

```mermaid
flowchart LR
    Text["Organiser's text"] --> Builder["Rule Builder"]
    Builder --> Check{"Code checks<br/>rule set"}
    Check -->|problems, up to 3 tries| Builder
    Check -->|valid| Draft["Draft, questions and<br/>unsupported rules"]
    Draft --> Practice["Practice auctions<br/>run by engine"]
    Practice --> Tester["Rule Tester<br/>explains findings"]
    Tester --> Review["Organiser reviews"]
    Review -->|change| Builder
    Review -->|approve| Publish["Normal publish step"]
```

| Agent | Input | Output | Tools |
|---|---|---|---|
| Rule Builder | Organiser's text, list of available blocks | Draft rule set, questions, unsupported rules | Look up a block, check a draft |
| Rule Tester | Rule set, practice results | Findings in plain language, each linked to a practice result | Run a practice auction from a fixed list of scenarios |

- **Model.** An open-weight model runs locally through Ollama, with no paid service. It must fit in 6 GB of graphics memory. The model is chosen by comparing candidates on the test set in NFR-AI-01, and its name is a setting (NFR-AI-05).
- **Reliable output.** The model must return JSON matching the rule schema. The same `checkRules` function used for manual rules checks the result.
- **Coordination.** Ordinary code moves work between agents and limits the number of rounds. Agents do not call each other.
- **Limits.** Agents have only the tools above. They cannot publish, reach bids or read participant data (FR-AI-07).
- **Queue.** One request runs at a time, with a time limit. Others wait in a BullMQ queue. The browser receives progress through the live connection.
- **Tracing.** Each step is saved in `agent_steps`: the input, tool call, output and duration (FR-AI-09).

A small local model may miss the 90% target. If it does, the form-based rule builder remains the main route and the agent is offered as a drafting aid.

## 10. Running the project

**Needed:** Node.js, Docker and Git. Ollama is needed from build step 7.

`docker-compose.yml` starts PostgreSQL, Redis and Mailpit. Redis uses the `noeviction` setting, so it never silently drops queued jobs. The API, worker and website run directly with Node.js for faster development. One command creates the tables, and another adds sample users and auctions. The README will give the exact steps, aiming for a working system within 30 minutes (NFR-MNT-04).

**If the project is hosted later,** it will need a server container, HTTPS, a real email service, daily database backups and monitoring. The design does not need to change, because these are configuration and deployment work.

## 11. Testing

| Level | What is tested | Requirements |
|---|---|---|
| Engine tests | Each block's normal, limit and invalid cases; repeated calculation gives the same result | NFR-REL-03, NFR-MNT-02 |
| Random-input tests | Generated bids never break fixed facts: the price never falls without a void, quantities and budgets are never exceeded | FR-BID-03, FR-RUL-03, FR-RUL-10 |
| Server tests | Real PostgreSQL: transactions, access for each role, hidden fields, repeated requests | NFR-SEC-03, NFR-SEC-04, FR-BID-07 |
| Concurrency test | 100 simultaneous bids, repeated 50 times | NFR-REL-01 |
| Failure tests | Server stopped during bidding; closing delayed; auction ends while the server is off; Redis or Ollama stopped during an auction | NFR-REL-02, 04, 05, NFR-AI-04 |
| Browser tests | Acceptance scenarios 6.1 and 6.2; lost connection; phone width; accessibility scan | NFR-USA-02, 03, 05 |
| Load test | 1,000 connections and 50 bids per second on one computer | NFR-PER-01, 02, 04 |

Engine and server tests run on every push. The load test runs before each release. Its results describe the test computer, not a future host.

## 12. Build plan

| Step | Result | Done when |
|---|---|---|
| 1. Foundation | Repository, PostgreSQL, Redis, API, worker, sign-in, automated tests | A user can register, verify through Mailpit and sign in |
| 2. Engine | English format, late-bid extension, reserve, winner | All engine tests pass without a database |
| 3. Auctions | Drafts, items, photos, publishing, browsing | A public auction can be published and found |
| 4. Bidding | Bid transaction, clock, results | The concurrency and failure tests pass |
| 5. Live website | Auction page, live updates, notices, dashboard | Scenario 6.1 passes in two browsers |
| 6. Private auctions and admin | Invitations, removal, reports, audit | Access tests pass for every role. **R1 complete** |
| 7. First agent | Rule Builder, stage 1: fills in the English auction form | A sentence about a car becomes a valid draft, and quality is measured on a first test set |
| 8. Custom rules | Slots, points, sealed bids, several winners, conditions | Scenario 6.2 passes |
| 9. Rule builder screens | Forms, summary, checks, practice auctions | Scenario 6.2 can be set up without code. **R2 complete** |
| 10. Multi-agent system | Rule Builder with tools, then Rule Tester | Scenario 6.3 passes and NFR-AI-01 is measured. **R3 complete** |

The original prototype was removed before step 1. It remains in the Git history, in the first commit.

## 13. Where each requirement is covered

| Requirements | Sections |
|---|---|
| FR-ACC | 2.1, 3.3, 7, 8 |
| FR-AUC | 3.2, 4.2, 5.2, 6, 7 |
| FR-PAR | 3.2, 5.4, 5.5 |
| FR-BRW | 6, 7, 8 |
| FR-BID | 4.2, 4.3, 5.1, 5.3 |
| FR-RUL | 4.2 to 4.6 |
| FR-RES | 4.5, 5.2, 6, 8 |
| FR-NOT | 2.4, 5.2, 5.3 |
| FR-AI, NFR-AI | 9 |
| FR-ADM | 3.2, 3.3, 6 |
| NFR-REL | 5.1, 5.2, 11 |
| NFR-PER | 2.2, 11 |
| NFR-SEC, NFR-PRI | 8, 9 |
| NFR-USA | 5.3, 7, 11 |
| NFR-MNT | 2.3, 4.3, 10, 11 |

## 14. Open points

| # | Point | Needed by |
|---|---|---|
| 1 | Real internship rules (requirements, question 1) | Step 8 |
| 2 | How to choose between several possible wins (requirements, question 2). Default: highest bid first | Step 8 |
| 3 | Which local model to use, chosen by comparing candidates | Step 7 |
| 4 | How long personal data is kept (NFR-PRI-05) | Before any public launch |
