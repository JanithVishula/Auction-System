import { createAuctionSchema, ownAuctionSchema } from '@auction/contracts';
import { useNavigate } from 'react-router';
import { request } from '../api.js';
import { useUser } from '../auth.js';
import { Button, Field, Problem } from '../components/controls.js';
import { Page } from '../components/Page.js';
import { ResendConfirmation } from '../components/ResendConfirmation.js';
import { useForm } from '../useForm.js';

export function NewAuctionPage() {
  const { user } = useUser();
  const navigate = useNavigate();
  const { errors, problem, pending, formProps } = useForm(createAuctionSchema, async (body) => {
    const result = await request(ownAuctionSchema, '/auctions', { method: 'POST', body });
    if (!result.ok) return result.message;
    await navigate(`/my-auctions/${result.data.id}`, { replace: true });
    return undefined;
  });

  if (user && !user.emailVerified) {
    return (
      <Page title="Confirm your email address first">
        <p>Open the link we emailed you. Then you can create auctions.</p>
        <ResendConfirmation email={user.email} />
      </Page>
    );
  }
  return (
    <div className="max-w-md">
      <Page title="Create an auction">
        <p>The highest bid wins. You can fill in the rest next, and nobody sees it until then.</p>
        <form {...formProps} className="space-y-6">
          <Field
            label="What are you selling?"
            name="title"
            hint="A short title, such as Toyota Corolla 2019"
            error={errors.title}
          />
          <Problem>{problem}</Problem>
          <Button type="submit" pending={pending}>
            Continue
          </Button>
        </form>
      </Page>
    </div>
  );
}
