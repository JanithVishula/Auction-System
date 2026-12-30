import {
  amountSchema,
  auctionCheckSchema,
  auctionSettingsSchema,
  ownAuctionSchema,
  type OwnAuction,
  type Problem as FieldProblem,
} from '@auction/contracts';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { request, type Failure } from '../api.js';
import { Button, Field, Problem, Select, TextArea } from '../components/controls.js';
import {
  CURRENCIES,
  currencyName,
  formatMoney,
  moneyToText,
  suggestIncrease,
  textToMoney,
} from '../money.js';
import { fieldToTime, formatSeconds, timeToField, timeZone } from '../time.js';
import { useForm } from '../useForm.js';

const priceSchema = z
  .number('Enter an amount, such as 5,000 or 99.50')
  .pipe(amountSchema)
  .nullable();

const schema = auctionSettingsSchema.omit({ rules: true }).extend({
  next: z.enum(['stay', 'review']),
  currency: z.string(),
  startPrice: priceSchema,
  minIncrease: priceSchema,
  buyNowPrice: priceSchema,
  reserve: priceSchema,
  lateBidSeconds: z.coerce.number(),
});

const PRICES = ['startPrice', 'minIncrease', 'buyNowPrice', 'reserve'] as const;
const TIMES = ['startAt', 'endAt'] as const;
const LATE_BID_CHOICES = [60, 120, 300, 600];

/** Turns what was typed into amounts, times and a list of details. */
function readForm(data: FormData, form: HTMLFormElement) {
  const text = (name: string) => {
    const value = data.get(name);
    return typeof value === 'string' ? value : '';
  };
  const currency = text('currency');
  const time = (name: string) => {
    // A half-filled date looks empty, but must not count as "no date".
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLInputElement && field.validity.badInput) return 'incomplete';
    return fieldToTime(text(name));
  };
  const values = data.getAll('detailValue');
  return {
    next: text('next') || 'stay',
    title: text('title'),
    // Browsers send line ends as two characters.
    description: text('description').replaceAll('\r\n', '\n'),
    details: data.getAll('detailName').map((name, index) => ({ name, value: values[index] })),
    currency,
    lateBidSeconds: text('lateBidSeconds'),
    ...Object.fromEntries(TIMES.map((name) => [name, time(name)])),
    ...Object.fromEntries(PRICES.map((name) => [name, textToMoney(text(name), currency)])),
  };
}

/** "rules.format.startPrice" belongs to the field "startPrice". */
const toErrors = (problems: FieldProblem[]) => ({
  errors: Object.fromEntries(
    problems.map(({ path, message }) => [path.replace(/^rules\.\w+\./, ''), message]),
  ),
});

const explain = (failure: Failure) =>
  failure.problems.length > 0 ? toErrors(failure.problems) : failure.message;

interface AuctionFormProps {
  auction: OwnAuction;
  onSaved: (auction: OwnAuction) => void;
}

/** Edits a draft or a scheduled auction. */
export function AuctionForm({ auction, onSaved }: AuctionFormProps) {
  const { rules } = auction;
  const isDraft = auction.status === 'draft';
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);

  const [currency, setCurrency] = useState(rules.currency.code);
  const [startPrice, setStartPrice] = useState(moneyToText(rules.format.startPrice, currency));
  const [minIncrease, setMinIncrease] = useState(moneyToText(rules.format.minIncrease, currency));
  const amount = textToMoney(startPrice, currency);
  const suggestion = amount && amountSchema.safeParse(amount).success ? suggestIncrease(amount) : 0;

  // Each row keeps its own key, so removing one does not mix up the others.
  const [details, setDetails] = useState(() =>
    auction.details.map((detail) => ({ ...detail, key: crypto.randomUUID() })),
  );
  const addDetail = useRef<HTMLButtonElement>(null);

  const { errors, problem, pending, formProps } = useForm(
    schema,
    async ({ next, currency: code, reserve, lateBidSeconds, ...values }) => {
      const { startPrice, minIncrease, buyNowPrice, ...settings } = values;
      const path = `/auctions/${auction.id}`;
      const saving = await request(ownAuctionSchema, path, {
        method: 'PATCH',
        body: {
          ...settings,
          rules: {
            ...rules,
            currency: { ...rules.currency, code },
            format: { ...rules.format, startPrice, minIncrease, buyNowPrice },
            timing: lateBidSeconds
              ? [{ type: 'extend-on-late-bid', version: 1, windowSeconds: lateBidSeconds }]
              : [],
            winners: { ...rules.winners, reserve },
          },
        },
      });
      if (!saving.ok) return explain(saving);
      onSaved(saving.data);

      if (next === 'review') {
        const check = await request(auctionCheckSchema, `${path}/check`);
        if (!check.ok) return check.message;
        if (check.data.problems.length > 0) return toErrors(check.data.problems);
        await navigate(`/my-auctions/${auction.id}/review`);
        return undefined;
      }
      setSaved(true);
      return undefined;
    },
    readForm,
  );

  const currencies = [...new Set([...CURRENCIES, rules.currency.code])].sort();
  const lateBid = rules.timing[0]?.windowSeconds ?? 0;
  const lateBidChoices = [...new Set([...LATE_BID_CHOICES, lateBid])].filter(Boolean);
  const count = Object.values(errors).filter(Boolean).length;

  return (
    <form {...formProps} className="space-y-10" onChange={() => setSaved(false)}>
      <fieldset className="space-y-6">
        <legend className="text-xl font-bold">What you are selling</legend>
        <Field label="Title" name="title" defaultValue={auction.title} error={errors.title} />
        <TextArea
          label="Description"
          name="description"
          defaultValue={auction.description}
          error={errors.description}
        />
        <div className="space-y-4">
          <h2 className="font-semibold">Details</h2>
          <p className="text-ink-soft">
            Facts people look for, such as the mileage or year of a car. Optional.
          </p>
          {details.map((detail, index) => (
            <div
              key={detail.key}
              role="group"
              aria-label={`Detail ${index + 1}`}
              className="grid gap-4 rounded-lg bg-wash p-4 sm:grid-cols-2"
            >
              <Field
                label="Name"
                name="detailName"
                defaultValue={detail.name}
                error={errors[`details.${index}.name`]}
              />
              <Field
                label="Value"
                name="detailValue"
                defaultValue={detail.value}
                error={errors[`details.${index}.value`]}
              />
              <button
                type="button"
                aria-label={`Remove detail ${index + 1}`}
                className="min-h-11 justify-self-start font-semibold underline underline-offset-4"
                onClick={() => {
                  setDetails(details.filter(({ key }) => key !== detail.key));
                  setSaved(false);
                  addDetail.current?.focus();
                }}
              >
                Remove
              </button>
            </div>
          ))}
          <Button
            ref={addDetail}
            secondary
            onClick={() => {
              setDetails([...details, { name: '', value: '', key: crypto.randomUUID() }]);
              setSaved(false);
            }}
          >
            Add a detail
          </Button>
          {errors.details && <p className="font-semibold text-problem">{errors.details}</p>}
        </div>
      </fieldset>

      <fieldset className="space-y-6">
        <legend className="text-xl font-bold">Prices</legend>
        <Select
          label="Currency"
          name="currency"
          value={currency}
          error={errors['code']}
          onChange={(event) => setCurrency(event.target.value)}
        >
          {currencies.map((code) => (
            <option key={code} value={code}>
              {currencyName(code)}
            </option>
          ))}
        </Select>
        <Field
          label="Start price"
          name="startPrice"
          inputMode="decimal"
          autoComplete="off"
          hint="The first bid must be at least this much."
          value={startPrice}
          error={errors.startPrice}
          onChange={(event) => setStartPrice(event.target.value)}
        />
        <div className="space-y-3">
          <Field
            label="Minimum increase"
            name="minIncrease"
            inputMode="decimal"
            autoComplete="off"
            hint="How much each new bid must add."
            value={minIncrease}
            error={errors.minIncrease}
            onChange={(event) => setMinIncrease(event.target.value)}
          />
          {suggestion > 0 && minIncrease.trim() === '' && (
            <Button secondary onClick={() => setMinIncrease(moneyToText(suggestion, currency))}>
              Use {formatMoney(suggestion, currency)}
            </Button>
          )}
        </div>
        <Field
          label="Buy now price (optional)"
          name="buyNowPrice"
          inputMode="decimal"
          autoComplete="off"
          hint="A bid of exactly this much wins at once."
          defaultValue={moneyToText(rules.format.buyNowPrice, currency)}
          error={errors.buyNowPrice}
        />
        <Field
          label="Reserve price (optional)"
          name="reserve"
          inputMode="decimal"
          autoComplete="off"
          hint="The lowest price you will accept. Bidders see only whether it has been met."
          defaultValue={moneyToText(rules.winners.reserve, currency)}
          error={errors.reserve}
        />
      </fieldset>

      <fieldset className="space-y-6">
        <legend className="text-xl font-bold">Time</legend>
        <p className="text-ink-soft">Times are in your time zone, {timeZone()}.</p>
        <Field
          label={isDraft ? 'Start (optional)' : 'Start'}
          name="startAt"
          type="datetime-local"
          hint={isDraft ? 'Leave empty to open as soon as you publish.' : undefined}
          defaultValue={timeToField(auction.startAt)}
          error={errors.startAt}
        />
        <Field
          label="End"
          name="endAt"
          type="datetime-local"
          defaultValue={timeToField(auction.endAt)}
          error={errors.endAt}
        />
        <Select
          label="Extra time after a late bid"
          name="lateBidSeconds"
          hint="Gives others a chance to answer a bid in the last moments."
          defaultValue={lateBid}
        >
          <option value={0}>None</option>
          {lateBidChoices.map((seconds) => (
            <option key={seconds} value={seconds}>
              {formatSeconds(seconds)}
            </option>
          ))}
        </Select>
      </fieldset>

      <div className="space-y-4">
        <Problem>
          {problem ?? (count > 0 && `Fix ${count === 1 ? 'the field' : `${count} fields`} above.`)}
        </Problem>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" name="next" value="stay" secondary={isDraft} pending={pending}>
            {isDraft ? 'Save draft' : 'Save changes'}
          </Button>
          {isDraft && (
            <Button type="submit" name="next" value="review" pending={pending}>
              Review and publish
            </Button>
          )}
          <p role="status">{saved && 'Saved'}</p>
        </div>
      </div>
    </form>
  );
}
