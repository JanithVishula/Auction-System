import { formatMoney, type BidHistory } from '@auction/contracts';
import { formatTime } from '../time.js';

/** Every bid, newest first. */
export function BidList({ history, currency }: { history: BidHistory; currency: string }) {
  const { bids, total } = history;
  return (
    <section aria-labelledby="bids-heading" className="max-w-prose">
      <h2 id="bids-heading" className="text-xl font-bold">
        Bids
      </h2>
      {total === 0 && <p className="mt-2">No bids yet.</p>}
      {total > bids.length && (
        <p className="mt-2 text-ink-soft">
          The newest {bids.length} of {total} bids.
        </p>
      )}
      <ol reversed className="mt-2">
        {bids.map(({ seq, bidder, amount, placedAt }) => (
          <li
            key={seq}
            className="flex flex-wrap justify-between gap-x-6 border-b border-rule py-2.5"
          >
            <span>
              {bidder} <span className="text-ink-soft">{formatTime(placedAt)}</span>
            </span>
            <strong>{formatMoney(amount, currency)}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}
