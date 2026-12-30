import { useSearchParams } from 'react-router';
import { useUser } from '../auth.js';
import { ButtonLink } from '../components/controls.js';
import { Page } from '../components/Page.js';

/** The link in the confirmation email ends here, with ?error=... if it did not work. */
export function EmailConfirmedPage() {
  const [search] = useSearchParams();
  const { user } = useUser();

  if (search.has('error')) {
    return (
      <Page title="This link no longer works">
        <p>
          Confirmation links work for 24 hours.{' '}
          {user ? 'Get a new one from your account.' : 'Sign in to get a new one.'}
        </p>
        <ButtonLink to="/account">{user ? 'Go to your account' : 'Sign in'}</ButtonLink>
      </Page>
    );
  }
  return (
    <Page title="Email address confirmed">
      <p>Your account is ready to use.</p>
      <ButtonLink to="/account">{user ? 'Go to your account' : 'Sign in'}</ButtonLink>
    </Page>
  );
}
