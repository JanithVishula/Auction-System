import {
  amountSchema,
  bidSchema,
  formatMoney,
  participationSchema,
  type BidHistory,
  type PublicAuction,
} from '@auction/contracts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useLocation } from 'react-router';
import { z } from 'zod';
import { request, useData } from '../api.js';
import { useUser } from '../auth.js';
import { Loading } from '../components/access.js';
import { Button, ButtonLink, Field, Problem, TextLink } from '../components/controls.js';
import { ResendConfirmation } from '../components/ResendConfirmation.js';
import { moneyToText, textToMoney } from '../money.js';
import { useForm } from '../useForm.js';
import { AuctionResult } from './AuctionResult.js';

interface PanelProps {
  auction: PublicAuction;
  history: BidHistory | undefined;
  /** Loads the auction and its bids again. */
  onChange: () => void;
}

/** Everything a visitor needs in order to bid, one step at a time. */
export function BidPanel(props: PanelProps) {
  const { user, loading } = useUser();
  const { pathname } = useLocation();
  const { phase } = props.auction;
  const [firstPhase] = useState(phase);
  const heading = useRef<HTMLHeadingElement>(null);

  // Buying ends the auction, and the form that had the focus disappears.
  useEffect(() => {
    if (phase !== firstPhase) heading.current?.focus();
  }, [phase, firstPhase]);

  if (loading) return <Loading />;
  const over = phase === 'ended';
  return (
    <section aria-labelledby="bid-heading" className="space-y-4 rounded-lg bg-wash p-5">
      <h2 id="bid-heading" ref={heading} tabIndex={-1} className="text-xl font-bold">
        {over ? 'Bidding has ended' : phase === 'open' ? 'Bid' : 'Take part'}
      </h2>
      {user ? (
        <Member {...props} email={user.email} emailVerified={user.emailVerified} />
      ) : over ? (
        <p>{publicResult(props.auction)}</p>
      ) : (
        <>
          <p>Sign in to take part in this auction.</p>
          <ButtonLink to="/sign-in" state={{ from: pathname }}>
            Sign in to bid
          </ButtonLink>
        </>
      )}
    </section>
  );
}

/** What anyone may know about how it ended. */
function publicResult({ currentPrice, reserveMet, currency }: PublicAuction): string {
  if (currentPrice === null) return 'Nobody bid.';
  if (!reserveMet) return 'Not sold, because no bid reached the secret reserve price.';
  return `Sold for ${formatMoney(currentPrice, currency)}.`;
}

function Member({
  email,
  emailVerified,
  ...props
}: PanelProps & { email: string; emailVerified: boolean }) {
  const { auction, history } = props;
  const path = `/auctions/${auction.id}`;
  const { result, replace } = useData(participationSchema, `${path}/participation`);
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const [justJoined, setJustJoined] = useState(false);

  // The button that was pressed is gone now.
  useEffect(() => {
    if (justJoined) status.current?.focus();
  }, [justJoined]);

  if (!result) return <Loading />;
  if (!result.ok) return <Problem>{result.message}</Problem>;
  const { isOrganiser, alias } = result.data;

  const over = auction.phase === 'ended';
  const outcome = (
    <AuctionResult id={auction.id} currency={auction.currency} isOrganiser={isOrganiser} />
  );

  if (isOrganiser) {
    if (over) return outcome;
    return (
      <p>
        This is your auction, so you cannot bid.{' '}
        <TextLink to={`/my-auctions/${auction.id}`}>Manage it</TextLink>
      </p>
    );
  }

  async function join() {
    if (pending) return;
    setPending(true);
    const joined = await request(participationSchema, `${path}/join`, { method: 'POST' });
    setPending(false);
    setProblem(joined.ok ? undefined : joined.message);
    if (!joined.ok) return;
    replace(joined.data);
    setJustJoined(true);
  }

  if (alias === null) {
    if (over) return <p>{publicResult(auction)}</p>;
    if (!emailVerified) {
      return (
        <>
          <p>Confirm your email address before you join. We sent a link to {email}.</p>
          <ResendConfirmation email={email} />
        </>
      );
    }
    return (
      <>
        <p>
          Others will see you as a number, such as “Bidder 7”. If you win, you and the organiser see
          each other’s email address.
        </p>
        <Problem>{problem}</Problem>
        <Button pending={pending} onClick={() => void join()}>
          Join this auction
        </Button>
      </>
    );
  }

  // In an English auction, the newest bid is always the highest.
  const leading = history?.bids[0]?.bidder === alias;
  return (
    <>
      <p ref={status} tabIndex={-1}>
        You are <strong>{alias}</strong>.{' '}
        {auction.phase === 'scheduled' && 'You can bid here once bidding opens.'}
        {leading && !over && 'You have the highest bid.'}
      </p>
      {auction.phase === 'open' && <BidForm {...props} />}
      {over && outcome}
    </>
  );
}

const bidFormSchema = z.object({
  amount: z.number('Enter an amount, such as 5,000 or 99.50').pipe(amountSchema),
});

function BidForm({ auction, onChange }: PanelProps) {
  const { currency, minimumBid, buyNowPrice } = auction;
  const money = (amount: number) => formatMoney(amount, currency);
  const [text, setText] = useState('');
  // The request ID stays the same when a bid is sent again, so it can never count twice.
  const [chosen, setChosen] = useState<{ amount: number; requestId: string }>();
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState(false);
  const field = useRef<HTMLDivElement>(null);

  const choose = (amount: number) => {
    setStatus('');
    setProblem(undefined);
    setChosen({ amount, requestId: crypto.randomUUID() });
  };
  const focusField = () => field.current?.querySelector('input')?.focus();
  const back = () => {
    // Puts the form back on the page first, so that its field can take the focus.
    flushSync(() => setChosen(undefined));
    focusField();
  };

  const { errors, formProps } = useForm(
    bidFormSchema,
    ({ amount }) => {
      if (amount < minimumBid) {
        const message = `Bid at least ${money(minimumBid)}`;
        return Promise.resolve({ errors: { amount: message } });
      }
      if (buyNowPrice !== null && amount > buyNowPrice) {
        const message = `Bid at most ${money(buyNowPrice)}, which buys the item at once`;
        return Promise.resolve({ errors: { amount: message } });
      }
      choose(amount);
      return Promise.resolve(undefined);
    },
    // An empty field is a mistake here, not "no amount".
    () => ({ amount: textToMoney(text, currency) ?? NaN }),
  );

  async function confirm() {
    if (!chosen || pending) return;
    setPending(true);
    const result = await request(bidSchema, `/auctions/${auction.id}/bids`, {
      method: 'POST',
      body: chosen,
    });
    setPending(false);
    if (result.ok) {
      setText('');
      setProblem(undefined);
      setStatus(`Your bid of ${money(result.data.amount)} was accepted.`);
      onChange();
    } else {
      setProblem(result.message);
      onChange();
      // Without a clear answer, the bid may have arrived, so the same one can be sent again.
      if (result.status < 400 || result.status >= 500) return;
    }
    back();
  }

  if (chosen) {
    const buying = chosen.amount === buyNowPrice;
    return (
      <div className="space-y-4">
        <ConfirmHeading>
          {buying ? 'Buy now for' : 'Bid'} {money(chosen.amount)}?
        </ConfirmHeading>
        <p>
          {buying && 'This wins and ends the auction at once. '}
          You cannot change or withdraw a bid.
        </p>
        <Problem>{problem}</Problem>
        <div className="flex flex-wrap gap-3">
          <Button pending={pending} onClick={() => void confirm()}>
            {problem ? 'Try again' : buying ? 'Confirm and buy' : 'Confirm bid'}
          </Button>
          <Button secondary pending={pending} onClick={() => !pending && back()}>
            Go back
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p role="status" className="font-semibold">
        {status}
      </p>
      <Problem>{problem}</Problem>
      <form {...formProps} className="space-y-4">
        <div ref={field} className="max-w-xs">
          <Field
            label={`Your bid (${currency})`}
            name="amount"
            inputMode="decimal"
            autoComplete="off"
            hint={`At least ${money(minimumBid)}`}
            value={text}
            error={errors.amount}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <Button type="submit">Continue</Button>
          {text === '' && minimumBid !== buyNowPrice && (
            <Button
              secondary
              onClick={() => {
                setText(moneyToText(minimumBid, currency));
                // This button disappears.
                focusField();
              }}
            >
              Use {money(minimumBid)}
            </Button>
          )}
          {buyNowPrice !== null && (
            <Button secondary onClick={() => choose(buyNowPrice)}>
              Buy now for {money(buyNowPrice)}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

/** Takes the focus, so that a screen reader reads what is about to be confirmed. */
function ConfirmHeading({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h3 ref={heading} tabIndex={-1} className="text-lg font-bold">
      {children}
    </h3>
  );
}
