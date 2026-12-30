import { ownAuctionSummarySchema, phaseOf, type OwnAuctionSummary } from '@auction/contracts';
import { Link } from 'react-router';
import { useData } from '../api.js';
import { Loading } from '../components/access.js';
import { ButtonLink } from '../components/controls.js';
import { LoadFailure } from '../components/LoadFailure.js';
import { Page } from '../components/Page.js';
import { formatTime } from '../time.js';

const listSchema = ownAuctionSummarySchema.array();

function describe(auction: OwnAuctionSummary): string {
  const { status, startAt, endAt } = auction;
  if (status === 'draft') return 'Draft. Only you can see it.';
  const phase = phaseOf(auction, new Date());
  if (phase === 'cancelled') return 'Cancelled';
  if (phase === 'scheduled') return `Opens ${startAt ? formatTime(startAt) : ''}`;
  return `${phase === 'open' ? 'Open until' : 'Ended'} ${endAt ? formatTime(endAt) : ''}`;
}

export function MyAuctionsPage() {
  const { result } = useData(listSchema, '/me/auctions');
  if (!result) return <Loading />;
  if (!result.ok) return <LoadFailure failure={result} />;

  return (
    <Page title="Your auctions" wide>
      {result.data.length === 0 && <p>You have not created any auctions yet.</p>}
      <ButtonLink to="/my-auctions/new">Create an auction</ButtonLink>
      {result.data.length > 0 && (
        <ul className="divide-y divide-rule border-t border-rule">
          {result.data.map((auction) => (
            <li key={auction.id} className="py-5">
              <h2 className="text-xl font-bold wrap-anywhere">
                <Link
                  to={`/my-auctions/${auction.id}`}
                  className="underline-offset-4 hover:underline"
                >
                  {auction.title}
                </Link>
              </h2>
              <p className="text-ink-soft">{describe(auction)}</p>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
