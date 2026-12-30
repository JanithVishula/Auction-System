import { useState } from 'react';
import { auth, CONFIRMED_PATH, problemWith } from '../auth.js';
import { Button, Problem } from './controls.js';

export function ResendConfirmation({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [problem, setProblem] = useState<string>();

  async function resend() {
    if (state === 'sending') return;
    setState('sending');
    const found = await problemWith(
      auth.sendVerificationEmail({ email, callbackURL: CONFIRMED_PATH }),
    );
    setProblem(found);
    setState(found ? 'idle' : 'sent');
  }

  return (
    <div className="space-y-3">
      <Button secondary pending={state === 'sending'} onClick={() => void resend()}>
        Send the email again
      </Button>
      <p role="status">{state === 'sent' && 'Sent. Check your inbox and spam folder.'}</p>
      <Problem>{problem}</Problem>
    </div>
  );
}
