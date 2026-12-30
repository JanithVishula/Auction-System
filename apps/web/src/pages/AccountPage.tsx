import { displayNameSchema } from '@auction/contracts';
import { useState } from 'react';
import { z } from 'zod';
import { auth, problemWith, useUser } from '../auth.js';
import { Button, Field, Problem } from '../components/controls.js';
import { Page } from '../components/Page.js';
import { ResendConfirmation } from '../components/ResendConfirmation.js';
import { useForm } from '../useForm.js';

const schema = z.object({ name: displayNameSchema });

export function AccountPage() {
  const { user } = useUser();
  const [saved, setSaved] = useState(false);
  const { errors, problem, pending, formProps } = useForm(schema, async (values) => {
    const found = await problemWith(auth.updateUser(values));
    setSaved(!found);
    return found;
  });

  if (!user) return null;
  return (
    <div className="max-w-md">
      <Page title="Your account">
        <section aria-labelledby="email-heading" className="space-y-3">
          <h2 id="email-heading" className="font-semibold">
            Email address
          </h2>
          <p className="wrap-anywhere">{user.email}</p>
          {user.emailVerified ? (
            <p className="text-ink-soft">Confirmed</p>
          ) : (
            <div className="space-y-4 rounded-lg bg-wash p-5">
              <p>
                <strong>Not confirmed yet.</strong> Open the link we emailed you. You need this
                before you can create an auction or bid.
              </p>
              <ResendConfirmation email={user.email} />
            </div>
          )}
        </section>
        <form {...formProps} className="space-y-6 border-t border-rule pt-6">
          <Field
            label="Display name"
            name="name"
            autoComplete="nickname"
            defaultValue={user.name}
            error={errors.name}
            onChange={() => setSaved(false)}
          />
          <Problem>{problem}</Problem>
          <div className="flex items-center gap-4">
            <Button type="submit" pending={pending}>
              Save name
            </Button>
            <p role="status">{saved && 'Saved'}</p>
          </div>
        </form>
      </Page>
    </div>
  );
}
