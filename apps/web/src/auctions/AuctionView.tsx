import { formatMoney, type PublicAuction } from '@auction/contracts';
import type { ReactNode } from 'react';
import { Paddle } from '../components/Paddle.js';
import { formatSeconds, formatTime } from '../time.js';
import { Gallery } from './Gallery.js';

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-6 border-b border-rule py-2.5">
      <dt className="text-ink-soft">{name}</dt>
      <dd className="font-semibold wrap-anywhere">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function when({ phase, startAt, endAt }: PublicAuction): string {
  if (phase === 'scheduled') return `Bidding opens ${formatTime(startAt)}`;
  if (phase === 'open') return `Open until ${formatTime(endAt)}`;
  if (phase === 'ended') return `Ended ${formatTime(endAt)}`;
  return 'This auction was cancelled';
}

/** "LKR 5,000.00" becomes "LKR 5,000", with a normal space so that it can use two lines. */
const forPaddle = (price: string) => price.replace(/\.0+$/, '').replace(/\s/g, ' ');

interface AuctionViewProps {
  auction: PublicAuction;
  /** Shown below the price, such as the bid form. */
  children?: ReactNode;
}

/** An auction as visitors see it. Organisers get the same view as a preview. */
export function AuctionView({ auction, children }: AuctionViewProps) {
  const money = (amount: number) => formatMoney(amount, auction.currency);
  const startPrice = money(auction.startPrice);
  const price = auction.currentPrice === null ? startPrice : money(auction.currentPrice);

  return (
    <div className="flex flex-col gap-10 md:flex-row md:justify-between">
      <div className="min-w-0 max-w-prose grow space-y-8">
        <div className="space-y-2">
          <p className="text-lg font-semibold">{when(auction)}</p>
          <p>
            {auction.currentPrice === null ? 'Start price' : 'Highest bid'} <strong>{price}</strong>
            {auction.currentPrice !== null &&
              auction.hasReserve &&
              (auction.reserveMet ? ' (reserve price met)' : ' (reserve price not met yet)')}
          </p>
          {auction.cancelReason && (
            <p className="wrap-anywhere whitespace-pre-line">Reason: {auction.cancelReason}</p>
          )}
          <p className="text-ink-soft wrap-anywhere">Run by {auction.organiserName}</p>
        </div>

        {children}

        <Gallery photos={auction.photos} title={auction.title} />

        {auction.description && (
          <p className="wrap-anywhere whitespace-pre-line">{auction.description}</p>
        )}

        {auction.details.length > 0 && (
          <Section title="Details">
            <dl>
              {auction.details.map((detail, index) => (
                <Fact key={index} name={detail.name}>
                  {detail.value}
                </Fact>
              ))}
            </dl>
          </Section>
        )}

        <Section title="How bidding works">
          <dl>
            <Fact name="Start price">{startPrice}</Fact>
            <Fact name="Each bid adds at least">{money(auction.minIncrease)}</Fact>
            {auction.buyNowPrice !== null && (
              <Fact name="Buy now price">{money(auction.buyNowPrice)}</Fact>
            )}
            <Fact name="Opens">{formatTime(auction.startAt)}</Fact>
            <Fact name="Ends">{formatTime(auction.endAt)}</Fact>
          </dl>
          <ul className="mt-4 list-disc space-y-2 pl-5">
            <li>The highest bid wins.</li>
            {auction.buyNowPrice !== null && (
              <li>A bid of the buy now price wins and ends the auction at once.</li>
            )}
            {auction.hasReserve && (
              <li>There is a secret reserve price. Below it, the item is not sold.</li>
            )}
            {auction.lateBidSeconds !== null && (
              <li>
                After a late bid, at least {formatSeconds(auction.lateBidSeconds)} always remain.
              </li>
            )}
            <li>
              When it ends, the winner and the organiser see each other’s email address, so they can
              arrange payment and handover.
            </li>
          </ul>
        </Section>
      </div>
      <div className="hidden shrink-0 p-4 md:block">
        <Paddle name={forPaddle(price)} raised={auction.phase === 'open'} />
      </div>
    </div>
  );
}
