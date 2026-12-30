import { emailAddressSchema } from '@auction/contracts';
import { useState } from 'react';
import { z } from 'zod';
import { auth, problemWith } from '../auth.js';
import { Button, Field, Problem, TextLink } from '../components/controls.js';
import { Page } from '../components/Page.js';
import { useForm } from '../useForm.js';

const schema = z.object({ email: emailAddressSchema });

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string>();
  const { errors, problem, pending, formProps } = useForm(schema, async ({ email }) => {
    const found = await problemWith(auth.requestPasswordReset({ email }));
    if (!found) setSentTo(email);
    return found;
  });

  if (sentTo) {
    return (
      <Page key="sent" title="Check your email" announce>
        <p>
          If <strong className="wrap-anywhere">{sentTo}</strong> has an account, a link to choose a
          new password is on its way. It works for 1 hour.
        </p>
        <TextLink to="/sign-in">Back to sign in</TextLink>
      </Page>
    );
  }
  return (
    <div className="max-w-md">
      <Page key="form" title="Forgot your password?">
        <p>Enter your email address to get a link for choosing a new one.</p>
        <form {...formProps} className="space-y-6">
          <Field
            label="Email address"
            name="email"
            type="email"
            autoComplete="username"
            error={errors.email}
          />
          <Problem>{problem}</Problem>
          <Button type="submit" pending={pending}>
            Send the link
          </Button>
        </form>
      </Page>
    </div>
  );
}
