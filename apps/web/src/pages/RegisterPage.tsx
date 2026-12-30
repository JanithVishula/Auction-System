import {
  displayNameSchema,
  emailAddressSchema,
  newPasswordSchema,
  PASSWORD_MIN_LENGTH,
} from '@auction/contracts';
import { useState } from 'react';
import { z } from 'zod';
import { auth, CONFIRMED_PATH, problemWith } from '../auth.js';
import { Button, Field, Problem, TextLink } from '../components/controls.js';
import { Paddle } from '../components/Paddle.js';
import { Page } from '../components/Page.js';
import { ResendConfirmation } from '../components/ResendConfirmation.js';
import { useForm } from '../useForm.js';

const schema = z.object({
  name: displayNameSchema,
  email: emailAddressSchema,
  password: newPasswordSchema,
});

export function RegisterPage() {
  const [name, setName] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const { errors, problem, pending, formProps } = useForm(schema, async (values) => {
    const found = await problemWith(auth.signUp.email({ ...values, callbackURL: CONFIRMED_PATH }));
    if (!found) setSentTo(values.email);
    return found;
  });

  return (
    <div className="flex justify-between gap-12">
      <div className="w-full max-w-md">
        {sentTo ? (
          <Page key="sent" title="Check your email" announce>
            <p>
              We sent a message to <strong className="wrap-anywhere">{sentTo}</strong>. Open the
              link in it to confirm your address.
            </p>
            <ResendConfirmation email={sentTo} />
            <p>
              Confirmed it? <TextLink to="/sign-in">Sign in</TextLink>
            </p>
          </Page>
        ) : (
          <Page key="form" title="Register">
            <form {...formProps} className="space-y-6">
              <Field
                label="Display name"
                name="name"
                autoComplete="nickname"
                error={errors.name}
                onChange={(event) => setName(event.target.value)}
              />
              <Field
                label="Email address"
                name="email"
                type="email"
                autoComplete="email"
                error={errors.email}
              />
              <Field
                label="Password"
                name="password"
                type="password"
                autoComplete="new-password"
                hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
                error={errors.password}
              />
              <Problem>{problem}</Problem>
              <Button type="submit" pending={pending}>
                Register
              </Button>
            </form>
            <p>
              Already registered? <TextLink to="/sign-in">Sign in</TextLink>
            </p>
          </Page>
        )}
      </div>
      <div className="hidden shrink-0 self-center p-4 md:block">
        <Paddle name={name.trim() || 'Your name'} raised={sentTo !== undefined} />
      </div>
    </div>
  );
}
