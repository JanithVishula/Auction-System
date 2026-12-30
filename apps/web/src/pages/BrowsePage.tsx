import {
  auctionPageSchema,
  formatMoney,
  photoUrl,
  PHASE_FILTERS,
  type AuctionPage,
} from '@auction/contracts';
import type { SubmitEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useData } from '../api.js';
import { Button, Field, Problem, TextLink } from '../components/controls.js';
import { Page } from '../components/Page.js';
import { formatTime } from '../time.js';

type Listing = AuctionPage['auctions'][number];

const FILTERS = { open: 'Open now', scheduled: 'Opening soon', ended: 'Ended' };

const isFilter = (value: string | null): value is keyof typeof FILTERS =>
  PHASE_FILTERS.some((phase) => phase === value);

function when({ phase, startAt, endAt }: Listing): string {
  if (phase === 'cancelled') return 'Cancelled';
  if (phase === 'scheduled') return `Opens ${formatTime(startAt)}`;
  return `${phase === 'open' ? 'Ends' : 'Ended'} ${formatTime(endAt)}`;
}

export function BrowsePage() {
  const [params, setParams] = useSearchParams();
  const chosen = params.get('phase');
  const phase = isFilter(chosen) ? chosen : 'open';
  const search = params.get('q')?.slice(0, 100) ?? '';
  const page = Math.max(1, Math.trunc(Number(params.get('page'))) || 1);

  const query = (changes: Record<string, string>) =>
    new URLSearchParams({ ...(search && { q: search }), phase, ...changes }).toString();
  const { result } = useData(auctionPageSchema, `/auctions?${query({ page: String(page) })}`);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get('q');
    const q = typeof text === 'string' ? text.trim() : '';
    setParams(q ? { q, phase } : { phase });
  }

  return (
    <Page title="Auctions" wide>
      <search>
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-md">
            {/* The key puts the right words back when someone presses the browser's back button. */}
            <Field
              key={search}
              label="Search"
              name="q"
              type="search"
              maxLength={100}
              defaultValue={search}
            />
          </div>
          <Button type="submit">Search</Button>
        </form>
      </search>

      <nav aria-label="Show" className="flex flex-wrap gap-x-6 gap-y-2 border-b border-rule">
        {PHASE_FILTERS.map((filter) => (
          <Link
            key={filter}
            to={`?${query({ phase: filter })}`}
            aria-current={filter === phase ? 'page' : undefined}
            className="-mb-px border-b-4 border-transparent py-2 font-semibold text-ink-soft hover:text-ink aria-[current]:border-ink aria-[current]:text-ink"
          >
            {FILTERS[filter]}
          </Link>
        ))}
      </nav>

      <p role="status" className={result?.ok && result.data.auctions.length > 0 ? 'sr-only' : ''}>
        {!result && 'Loading...'}
        {result?.ok && describe(result.data, search)}
      </p>
      {result && !result.ok && <Problem>{result.message}</Problem>}

      {result?.ok && result.data.auctions.length > 0 && (
        <ul className="divide-y divide-rule">
          {result.data.auctions.map((auction) => (
            <li
              key={auction.id}
              className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-5"
            >
              <div className="flex min-w-0 items-center gap-4 sm:gap-6">
                {auction.photo && (
                  <img
                    src={photoUrl(auction.photo, 'small')}
                    alt=""
                    loading="lazy"
                    className="h-20 w-24 shrink-0 rounded-lg bg-wash object-cover sm:h-24 sm:w-32"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="text-xl font-bold wrap-anywhere">
                    <Link
                      to={`/auctions/${auction.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {auction.title}
                    </Link>
                  </h2>
                  <p className="text-ink-soft">{when(auction)}</p>
                </div>
              </div>
              <p>
                <span className="text-ink-soft">
                  {auction.currentPrice === null ? 'Start price' : 'Highest bid'}{' '}
                </span>
                <strong>
                  {formatMoney(auction.currentPrice ?? auction.startPrice, auction.currency)}
                </strong>
              </p>
            </li>
          ))}
        </ul>
      )}

      {result?.ok && (page > 1 || result.data.hasMore) && (
        <nav aria-label="Pages" className="flex gap-6">
          {page > 1 && <TextLink to={`?${query({ page: String(page - 1) })}`}>Previous</TextLink>}
          {result.data.hasMore && (
            <TextLink to={`?${query({ page: String(page + 1) })}`}>Next</TextLink>
          )}
        </nav>
      )}
    </Page>
  );
}

function describe({ auctions }: AuctionPage, search: string): string {
  if (auctions.length > 0) return `Showing ${auctions.length}`;
  return search ? 'Nothing matches your search here.' : 'There are no auctions here right now.';
}
