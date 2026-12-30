import { useUser } from '../auth.js';
import { ButtonLink } from '../components/controls.js';
import { Paddle } from '../components/Paddle.js';
import { Page } from '../components/Page.js';

export function HomePage() {
  const { user, loading } = useUser();
  return (
    <div className="flex flex-col gap-12 md:flex-row md:items-center md:justify-between">
      <div>
        <Page title="Run an auction by your own rules">
          <p className="text-lg">
            Sell a car to the highest bidder, or share out internship places with points. Open it to
            everyone or only to the people you invite.
          </p>
          <p className="text-ink-soft">
            Creating auctions is still being built. For now you can set up your account.
          </p>
          {!loading && !user && <ButtonLink to="/register">Register</ButtonLink>}
          {user && <ButtonLink to="/account">Go to your account</ButtonLink>}
        </Page>
      </div>
      <div className="shrink-0 self-center p-4">
        <Paddle name={user?.name ?? 'Your bid'} raised />
      </div>
    </div>
  );
}
