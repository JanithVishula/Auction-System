import { auctionResultsSchema, formatMoney, type AuctionResults } from '@auction/contracts';
import { useEffect } from 'react';
import { useData } from '../api.js';
import { Problem } from '../components/controls.js';

interface AuctionResultProps {
  id: string;
  currency: string;
  isOrganiser: boolean;
}

/** How the auction ended for the organiser or for one bidder. */
export function AuctionResult({ id, currency, isOrganiser }: AuctionResultProps) {
  const { result, reload } = useData(auctionResultsSchema, `/auctions/${id}/results`);

  // The server needs about a second after the end to work out the result.
  useEffect(() => {
    if (!result?.ok || result.data.final) return;
    const timer = setTimeout(reload, 2000);
    return () => clearTimeout(timer);
  });

  if (result && !result.ok) return <Problem>{result.message}</Problem>;
  const found = result?.data.final ? result.data : undefined;
  return (
    <div role="status" className="space-y-3">
      <p className="font-semibold">
        {found
          ? describe(found, isOrganiser, (amount) => formatMoney(amount, currency))
          : 'Working out the result...'}
      </p>
      {found?.contact && (
        <p className="wrap-anywhere">
          Arrange payment and handover with {found.contact.name}:{' '}
          <a
            href={`mailto:${found.contact.email}`}
            className="font-semibold underline underline-offset-4 hover:decoration-2"
          >
            {found.contact.email}
          </a>
        </p>
      )}
    </div>
  );
}

function describe(
  { winningBid, results }: AuctionResults,
  isOrganiser: boolean,
  money: (amount: number) => string,
): string {
  if (isOrganiser) {
    const winner = results.find(({ outcome }) => outcome === 'won');
    if (winner && winningBid !== null) return `Sold to ${winner.bidder} for ${money(winningBid)}.`;
    if (results.length === 0) return 'Not sold, because nobody bid.';
    return 'Not sold, because no bid reached your reserve price.';
  }
  const [mine] = results;
  if (!mine) return 'You joined, but did not bid.';
  if (winningBid === null) return 'Nobody won, because no bid reached the secret reserve price.';
  if (mine.outcome === 'won') return `You won. You pay ${money(winningBid)}.`;
  return `You did not win. The winning bid was ${money(winningBid)}.`;
}
