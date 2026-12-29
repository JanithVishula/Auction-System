import { healthSchema, type Health } from '@auction/contracts';
import { useEffect, useState } from 'react';

type State = 'loading' | 'unreachable' | Health;

/** Temporary page that shows whether the parts of the system can reach each other. */
export function App() {
  const [state, setState] = useState<State>('loading');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then(async (response) => setState(healthSchema.parse(await response.json())))
      .catch(() => {
        if (!controller.signal.aborted) setState('unreachable');
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-2xl font-semibold">Auction Platform</h1>
      <div className="mt-4" role="status">
        {state === 'loading' && <p>Checking the system...</p>}
        {state === 'unreachable' && <p>The API is not reachable. Is it running?</p>}
        {typeof state === 'object' && (
          <ul className="space-y-1">
            <li>API: up</li>
            <li>PostgreSQL: {state.postgres}</li>
            <li>Redis: {state.redis}</li>
          </ul>
        )}
      </div>
    </main>
  );
}
