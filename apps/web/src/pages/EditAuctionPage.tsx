import { ownAuctionSchema, phaseOf, toPublicAuction } from '@auction/contracts';
import { useParams } from 'react-router';
import { useData } from '../api.js';
import { AuctionForm } from '../auctions/AuctionForm.js';
import { AuctionView } from '../auctions/AuctionView.js';
import { CancelForm } from '../auctions/CancelForm.js';
import { PhotosEditor } from '../auctions/PhotosEditor.js';
import { useUser } from '../auth.js';
import { Loading } from '../components/access.js';
import { TextLink } from '../components/controls.js';
import { LoadFailure } from '../components/LoadFailure.js';
import { Page } from '../components/Page.js';
import { formatMoney } from '../money.js';

/** Where an organiser changes, publishes or cancels one of their auctions. */
export function EditAuctionPage() {
  const { id = '' } = useParams();
  const { user } = useUser();
  const { result, replace } = useData(ownAuctionSchema, `/me/auctions/${encodeURIComponent(id)}`);
  if (!result) return <Loading />;
  if (!result.ok) return <LoadFailure failure={result} />;

  const auction = result.data;
  const now = new Date();
  const isDraft = auction.status === 'draft';
  const canEdit = isDraft || phaseOf(auction, now) === 'scheduled';
  const canCancel = ['scheduled', 'open', 'closed'].includes(auction.status);
  const { reserve } = auction.rules.winners;

  return (
    // The new key moves the focus to the heading after cancelling.
    <Page
      key={`${id} ${auction.status}`}
      title={auction.title}
      announce={auction.status === 'cancelled'}
      wide={!canEdit}
    >
      {isDraft ? (
        <p className="text-ink-soft">This is a draft. Only you can see it.</p>
      ) : (
        <p>
          <TextLink to={`/auctions/${id}`}>See the public page</TextLink>
        </p>
      )}
      {canEdit ? (
        <>
          {!isDraft && <p>You can change this auction until bidding opens.</p>}
          <PhotosEditor auction={auction} onSaved={replace} />
          <AuctionForm auction={auction} onSaved={replace} />
        </>
      ) : (
        <>
          {reserve !== null && (
            <p>
              Your secret reserve price is{' '}
              <strong>{formatMoney(reserve, auction.rules.currency.code)}</strong>.
            </p>
          )}
          <AuctionView auction={toPublicAuction(auction, user?.name ?? '', now)} />
        </>
      )}
      {canCancel && (
        <div className="max-w-prose">
          <CancelForm id={id} onCancelled={replace} />
        </div>
      )}
    </Page>
  );
}
