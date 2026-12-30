import type { Failure } from '../api.js';
import { NotFoundPage } from '../pages/NotFoundPage.js';
import { Unreachable } from './access.js';
import { Page } from './Page.js';

/** Shown instead of a page whose data could not be loaded. */
export function LoadFailure({ failure }: { failure: Failure }) {
  if (failure.status === 404) return <NotFoundPage />;
  if (failure.status === 0 || failure.status >= 500) return <Unreachable />;
  return (
    <Page title="This page cannot be shown">
      <p>{failure.message}</p>
    </Page>
  );
}
