import { auctionCheckSchema, ownAuctionSchema, toPublicAuction } from '@auction/contracts';
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { request, useData } from '../api.js';
import { AuctionView } from '../auctions/AuctionView.js';
import { useUser } from '../auth.js';
import { Loading } from '../components/access.js';
import { Button, Problem, TextLink } from '../components/controls.js';
import { LoadFailure } from '../components/LoadFailure.js';
import { Page } from '../components/Page.js';

/** The last look before an auction becomes public. */
export function ReviewAuctionPage() {
  const { id = '' } = useParams();
  const { user } = useUser();
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState(false);
  const path = encodeURIComponent(id);
  const { result: own } = useData(ownAuctionSchema, `/me/auctions/${path}`);
  const { result: check } = useData(auctionCheckSchema, `/auctions/${path}/check`);

  if (own && !own.ok) return <LoadFailure failure={own} />;
  if (check && !check.ok) return <LoadFailure failure={check} />;
  if (!own || !check) return <Loading />;
  if (own.data.status !== 'draft' || check.data.problems.length > 0) {
    return <Navigate to={`/my-auctions/${id}`} replace />;
  }

  async function publish() {
    if (pending) return;
    setPending(true);
    const result = await request(ownAuctionSchema, `/auctions/${path}/publish`, { method: 'POST' });
    setPending(false);
    if (result.ok) await navigate(`/auctions/${id}`, { replace: true });
    else setProblem([result.message, ...result.problems.map((p) => `${p.message}.`)].join(' '));
  }

  const opensNow = own.data.startAt === null;
  return (
    <Page title="Check your auction" wide>
      <p className="max-w-prose">
        This is what everyone will see.{' '}
        {opensNow
          ? 'Bidding opens as soon as you publish, and after that you cannot change it.'
          : 'You can still change it until bidding opens.'}
      </p>
      <div className="rounded-lg border border-edge p-5 sm:p-8">
        <h2 className="mb-6 text-2xl font-bold wrap-anywhere">{own.data.title}</h2>
        <AuctionView auction={toPublicAuction(own.data, user?.name ?? '', new Date())} />
      </div>
      <Problem>{problem}</Problem>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <Button pending={pending} onClick={() => void publish()}>
          Publish
        </Button>
        <TextLink to={`/my-auctions/${id}`}>Keep editing</TextLink>
      </div>
    </Page>
  );
}
