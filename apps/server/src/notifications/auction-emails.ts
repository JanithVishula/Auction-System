import type { Result } from '@auction/engine';
import { eq } from 'drizzle-orm';
import type { Transaction } from '../database/record-event.js';
import { participants, users } from '../database/schema.js';
import type { Email } from '../email/email.js';
import { saveJob } from '../queue/outbox.js';

interface About {
  id: string;
  title: string;
  /** Address of the website. */
  website: string;
}

const linkTo = ({ id, website }: About) => new URL(`/auctions/${id}`, website).href;

const joined = (tx: Transaction, auctionId: string) =>
  tx
    .select({ participantId: participants.id, email: users.email })
    .from(participants)
    .innerJoin(users, eq(users.id, participants.userId))
    .where(eq(participants.auctionId, auctionId));

/** Tells the organiser and everyone with a bid how the auction ended. */
export async function emailResults(
  tx: Transaction,
  about: About & { organiserId: string; currency: string },
  results: readonly Result[],
): Promise<void> {
  const { title, currency, organiserId } = about;
  const common = { title, currency, url: linkTo(about) };
  const [organiser] = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, organiserId));
  if (!organiser) throw new Error('The auction has no organiser');
  const emails = new Map(
    (await joined(tx, about.id)).map(({ participantId, email }) => [participantId, email]),
  );

  const winner = results.find((result) => result.outcome === 'won');
  const winningBid = winner?.price ?? null;
  const toBidders = results.map(({ participantId, outcome }): Email => {
    const to = emails.get(participantId);
    if (!to) throw new Error('A result belongs to someone who has not joined');
    return {
      template: outcome === 'won' ? 'auction-won' : 'auction-lost',
      to,
      winningBid,
      ...common,
    };
  });
  await saveJob(
    tx,
    'email',
    {
      template: 'auction-ended',
      to: organiser.email,
      winningBid,
      hasBids: results.length > 0,
      ...common,
    },
    ...toBidders,
  );
}

/** Tells everyone who joined, whether or not they had bid. */
export async function emailCancelled(tx: Transaction, about: About): Promise<void> {
  const people = await joined(tx, about.id);
  const { title } = about;
  const url = linkTo(about);
  await saveJob(
    tx,
    'email',
    ...people.map(({ email }): Email => ({ template: 'auction-cancelled', to: email, title, url })),
  );
}
