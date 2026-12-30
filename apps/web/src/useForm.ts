import { useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import type { z } from 'zod';

type Errors = Partial<Record<string, string>>;

/** A message for the whole form, or messages for fields, or undefined if all went well. */
type Outcome = string | { errors: Errors } | undefined;

const readFields = (data: FormData): unknown => Object.fromEntries(data);

/**
 * Checks a form with a Zod schema, then runs `submit` with the clean values. `read` can
 * turn the raw fields into another shape first. Errors are listed by path, such as
 * "title" or "details.0.name".
 */
export function useForm<Schema extends z.ZodObject>(
  schema: Schema,
  submit: (values: z.output<Schema>) => Promise<Outcome>,
  read: (data: FormData, form: HTMLFormElement) => unknown = readFields,
) {
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState(false);

  // Shows the messages first, so that a screen reader reads them with the field.
  function show(form: HTMLFormElement, found: Errors, message?: string) {
    flushSync(() => {
      setErrors(found);
      setProblem(message);
    });
    form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  async function send(form: HTMLFormElement, submitter: HTMLElement | null) {
    const result = schema.safeParse(read(new FormData(form, submitter), form));
    const found: Errors = {};
    for (const issue of result.error?.issues ?? []) found[issue.path.join('.')] ??= issue.message;
    show(form, found);
    if (!result.success) return;

    setPending(true);
    const outcome = await submit(result.data);
    setPending(false);
    if (typeof outcome === 'object') show(form, outcome.errors);
    else setProblem(outcome);
  }

  return {
    errors,
    problem,
    pending,
    formProps: {
      noValidate: true,
      onSubmit: (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!pending) void send(event.currentTarget, event.nativeEvent.submitter);
      },
    },
  };
}
