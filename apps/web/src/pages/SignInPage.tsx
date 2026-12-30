import { emailAddressSchema } from '@auction/contracts';
import { z } from 'zod';
import { auth, problemWith } from '../auth.js';
import { Button, Field, Problem, TextLink } from '../components/controls.js';
import { Page } from '../components/Page.js';
import { useForm } from '../useForm.js';

const schema = z.object({
  email: emailAddressSchema,
  password: z.string().min(1, 'Enter your password'),
});

export function SignInPage() {
  // Once signed in, SignedOutOnly moves the person to the right page.
  const { errors, problem, pending, formProps } = useForm(schema, (values) =>
    problemWith(auth.signIn.email(values)),
  );

  return (
    <div className="max-w-md">
      <Page title="Sign in">
        <form {...formProps} className="space-y-6">
          <Field
            label="Email address"
            name="email"
            type="email"
            autoComplete="username"
            error={errors.email}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            error={errors.password}
          />
          <Problem>{problem}</Problem>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button type="submit" pending={pending}>
              Sign in
            </Button>
            <TextLink to="/forgot-password">Forgot your password?</TextLink>
          </div>
        </form>
        <p>
          New here? <TextLink to="/register">Register</TextLink>
        </p>
      </Page>
    </div>
  );
}
