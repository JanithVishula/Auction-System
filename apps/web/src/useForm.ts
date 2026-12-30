import { useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import type { z } from 'zod';

/**
 * Checks a form with a Zod schema, then runs `submit` with the clean values.
 * `submit` returns a message if something went wrong.
 */
export function useForm<Schema extends z.ZodObject>(
  schema: Schema,
  submit: (values: z.output<Schema>) => Promise<string | undefined>,
) {
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState(false);

  async function send(form: HTMLFormElement) {
    const result = schema.safeParse(Object.fromEntries(new FormData(form)));
    const found: Partial<Record<string, string>> = {};
    for (const issue of result.error?.issues ?? []) found[String(issue.path[0])] ??= issue.message;

    // Show the messages first, so that a screen reader reads them with the field.
    flushSync(() => {
      setErrors(found);
      setProblem(undefined);
    });
    if (!result.success) {
      form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    setPending(true);
    setProblem(await submit(result.data));
    setPending(false);
  }

  return {
    errors,
    problem,
    pending,
    formProps: {
      noValidate: true,
      onSubmit: (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!pending) void send(event.currentTarget);
      },
    },
  };
}
