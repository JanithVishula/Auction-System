import { bidHistorySchema, publicAuctionSchema } from '@auction/contracts';
import { useParams } from 'react-router';
import { useData } from '../api.js';
import { AuctionView } from '../auctions/AuctionView.js';
import { BidList } from '../auctions/BidList.js';
import { BidPanel } from '../auctions/BidPanel.js';
import { Loading } from '../components/access.js';
import { Problem } from '../components/controls.js';
import { LoadFailure } from '../components/LoadFailure.js';
import { Page } from '../components/Page.js';

export function AuctionPage() {
  const { id = '' } = useParams();
  const path = `/auctions/${encodeURIComponent(id)}`;
  const { result, reload } = useData(publicAuctionSchema, path);
  const { result: bids, reload: reloadBids } = useData(bidHistorySchema, `${path}/bids`);
  if (!result) return <Loading />;
  if (!result.ok) return <LoadFailure failure={result} />;

  const auction = result.data;
  const history = bids?.ok ? bids.data : undefined;
  const refresh = () => {
    reload();
    reloadBids();
  };

  return (
    <Page key={id} title={auction.title} wide>
      <AuctionView auction={auction}>
        {auction.phase !== 'cancelled' && (
          <BidPanel auction={auction} history={history} onChange={refresh} />
        )}
      </AuctionView>
      {history && auction.phase !== 'scheduled' && (
        <BidList history={history} currency={auction.currency} />
      )}
      {bids && !bids.ok && <Problem>The bids could not be loaded. {bids.message}</Problem>}
    </Page>
  );
}
