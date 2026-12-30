import { newPasswordSchema, PASSWORD_MIN_LENGTH } from '@auction/contracts';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { auth, problemWith } from '../auth.js';
import { Button, ButtonLink, Field, Problem, TextLink } from '../components/controls.js';
import { Page } from '../components/Page.js';
import { useForm } from '../useForm.js';

const schema = z.object({ newPassword: newPasswordSchema });

export function ResetPasswordPage() {
  const token = useSearchParams()[0].get('token');
  const { refetch } = auth.useSession();
  const [done, setDone] = useState(false);
  const { errors, problem, pending, formProps } = useForm(schema, async ({ newPassword }) => {
    const found = await problemWith(auth.resetPassword({ newPassword, token: token ?? '' }));
    if (!found) {
      setDone(true);
      // The reset signed out every browser, which may include this one.
      await refetch();
    }
    return found;
  });

  if (done) {
    return (
      <Page key="done" title="Password changed" announce>
        <p>You have been signed out everywhere. Sign in with your new password.</p>
        <ButtonLink to="/sign-in">Sign in</ButtonLink>
      </Page>
    );
  }
  if (!token) {
    return (
      <Page key="incomplete" title="This link is incomplete">
        <p>Open the link in the email again, or ask for a new one.</p>
        <ButtonLink to="/forgot-password">Get a new link</ButtonLink>
      </Page>
    );
  }
  return (
    <div className="max-w-md">
      <Page key="form" title="Choose a new password">
        <form {...formProps} className="space-y-6">
          <Field
            label="New password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
            error={errors.newPassword}
          />
          <Problem>{problem}</Problem>
          <Button type="submit" pending={pending}>
            Change password
          </Button>
        </form>
        <p>
          Link not working? <TextLink to="/forgot-password">Get a new link</TextLink>
        </p>
      </Page>
    </div>
  );
}
