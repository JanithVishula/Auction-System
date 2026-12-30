import { createAuthClient } from 'better-auth/react';
import { useState } from 'react';

/** Talks to /api/auth. */
export const auth = createAuthClient();

/** Who is signed in. Every component using this updates when that changes. */
export function useUser() {
  const { data, isPending, error } = auth.useSession();
  // Better Auth checks again after some requests. Only the first check counts as loading,
  // otherwise a form would disappear, with everything typed in it, during a later one.
  const [checked, setChecked] = useState(false);
  if (!isPending && !checked) setChecked(true);
  return { user: data?.user, loading: isPending && !checked, failed: error !== null };
}

/** Where the link in a confirmation email ends up. */
export const CONFIRMED_PATH = '/email-confirmed';

interface Reply {
  error: { code?: string; message?: string; status: number } | null;
}

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'That email address and password do not match an account.',
  INVALID_TOKEN: 'This link has expired or was already used.',
  EMAIL_ALREADY_VERIFIED: 'Your email address is already confirmed. Reload the page.',
};

/** Runs a request and returns what went wrong in plain words, or undefined if it worked. */
export async function problemWith(request: Promise<Reply>): Promise<string | undefined> {
  try {
    const { error } = await request;
    if (!error) return undefined;
    // The server says how long to wait.
    if (error.code === 'TOO_MANY_REQUESTS' && error.message) return error.message;
    const known = error.code && MESSAGES[error.code];
    if (known) return known;
    if (error.status === 401) return 'You have been signed out. Sign in again.';
  } catch {
    // The request never got an answer.
  }
  return 'The server did not answer properly. Try again in a moment.';
}
