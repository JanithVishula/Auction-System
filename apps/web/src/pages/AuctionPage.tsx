import { publicAuctionSchema } from '@auction/contracts';
import { useParams } from 'react-router';
import { useData } from '../api.js';
import { AuctionView } from '../auctions/AuctionView.js';
import { Loading } from '../components/access.js';
import { LoadFailure } from '../components/LoadFailure.js';
import { Page } from '../components/Page.js';

export function AuctionPage() {
  const { id = '' } = useParams();
  const { result } = useData(publicAuctionSchema, `/auctions/${encodeURIComponent(id)}`);
  if (!result) return <Loading />;
  if (!result.ok) return <LoadFailure failure={result} />;

  return (
    <Page key={id} title={result.data.title} wide>
      {result.data.phase === 'open' && (
        <p className="rounded-lg bg-wash px-4 py-3">
          Bidding is still being built, so nobody can bid yet.
        </p>
      )}
      <AuctionView auction={result.data} />
    </Page>
  );
}
