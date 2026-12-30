import { Navigate, Outlet, useLocation } from 'react-router';
import { useUser } from '../auth.js';
import { Page } from './Page.js';

// These only choose which page to show. The server makes its own checks on every request.

export function SignedInOnly() {
  const { user, loading, failed } = useUser();
  const location = useLocation();
  if (user) return <Outlet />;
  if (loading) return <Loading />;
  if (failed) return <Unreachable />;
  return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
}

/** Also moves people on once they have signed in, back to the page they first asked for. */
export function SignedOutOnly() {
  const { user, loading } = useUser();
  const state = useLocation().state as { from?: string } | null;
  if (user) return <Navigate to={state?.from ?? '/account'} replace />;
  if (loading) return <Loading />;
  return <Outlet />;
}

export function Loading() {
  return <p role="status">Loading...</p>;
}

export function Unreachable() {
  return (
    <Page title="The server is not answering">
      <p>Check that it is running, then reload this page.</p>
    </Page>
  );
}
