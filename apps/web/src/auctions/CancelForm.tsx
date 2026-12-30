import { cancelAuctionSchema, ownAuctionSchema, type OwnAuction } from '@auction/contracts';
import { request } from '../api.js';
import { Button, Problem, TextArea } from '../components/controls.js';
import { useForm } from '../useForm.js';

interface CancelFormProps {
  id: string;
  onCancelled: (auction: OwnAuction) => void;
}

export function CancelForm({ id, onCancelled }: CancelFormProps) {
  const { errors, problem, pending, formProps } = useForm(cancelAuctionSchema, async (body) => {
    const path = `/auctions/${id}/cancel`;
    const result = await request(ownAuctionSchema, path, { method: 'POST', body });
    if (!result.ok) return result.message;
    onCancelled(result.data);
    return undefined;
  });

  return (
    <section aria-labelledby="cancel-heading" className="space-y-4 border-t border-rule pt-8">
      <h2 id="cancel-heading" className="text-xl font-bold">
        Cancel this auction
      </h2>
      <p>This cannot be undone.</p>
      <form {...formProps} className="space-y-6">
        <TextArea
          label="Reason"
          name="reason"
          rows={3}
          hint="Everyone who can see the auction will see this."
          error={errors.reason}
        />
        <Problem>{problem}</Problem>
        <Button type="submit" secondary pending={pending}>
          Cancel the auction
        </Button>
      </form>
    </section>
  );
}
