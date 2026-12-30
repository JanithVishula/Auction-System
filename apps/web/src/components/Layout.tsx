import { useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router';
import { auth, problemWith, useUser } from '../auth.js';
import { Problem, TextLink } from './controls.js';

export function Layout() {
  const { user, loading } = useUser();
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string>();

  async function signOut() {
    const found = await problemWith(auth.signOut());
    setProblem(found);
    if (!found) await navigate('/');
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-5">
      <header className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-b border-rule py-4">
        <Link to="/" className="text-lg font-extrabold [font-stretch:115%]">
          Auction Platform
        </Link>
        <nav
          aria-label="Main"
          className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-6 gap-y-1"
        >
          <TextLink to="/auctions">Auctions</TextLink>
          {user ? (
            <>
              <TextLink to="/my-auctions">Your auctions</TextLink>
              <Link
                to="/account"
                className="block max-w-48 truncate py-2 font-semibold underline underline-offset-4 hover:decoration-2"
              >
                {user.name}
              </Link>
              <button
                type="button"
                className="min-h-11 shrink-0 font-semibold underline underline-offset-4 hover:decoration-2"
                onClick={() => void signOut()}
              >
                Sign out
              </button>
            </>
          ) : (
            !loading && (
              <>
                <TextLink to="/sign-in">Sign in</TextLink>
                <TextLink to="/register">Register</TextLink>
              </>
            )
          )}
        </nav>
      </header>
      <main className="grow py-10 md:py-16">
        <Problem>{problem}</Problem>
        <Outlet />
      </main>
    </div>
  );
}
