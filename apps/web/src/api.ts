import { problemSchema, type Problem } from '@auction/contracts';
import { useEffect, useState } from 'react';
import { z } from 'zod';

export interface Failure {
  ok: false;
  /** 0 when no answer came. */
  status: number;
  message: string;
  problems: Problem[];
}

export type Result<Data> = { ok: true; data: Data } | Failure;

const failureSchema = z.object({
  message: z.string(),
  code: z.string(),
  data: z.object({ problems: z.array(problemSchema).default([]) }),
});

const NO_ANSWER = 'The server did not answer properly. Try again in a moment.';

/**
 * Sends a request to our API, as JSON or as a form with files,
 * and checks the shape of the answer. Never throws.
 */
export async function request<Data>(
  schema: z.ZodType<Data>,
  path: string,
  { method = 'GET', body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<Result<Data>> {
  const isForm = body instanceof FormData;
  let status = 0;
  try {
    const response = await fetch(`/api${path}`, {
      method,
      signal,
      headers: body === undefined || isForm ? undefined : { 'content-type': 'application/json' },
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    status = response.status;
    const answer: unknown = await response.json();
    if (response.ok) return { ok: true, data: schema.parse(answer) };

    const { message, data } = failureSchema.parse(answer);
    return { ok: false, status, message: message.replace(/\.?$/, '.'), problems: data.problems };
  } catch {
    return { ok: false, status, message: NO_ANSWER, problems: [] };
  }
}

/** Loads data for a page. `result` is undefined while loading. */
export function useData<Data>(schema: z.ZodType<Data>, path: string) {
  const [loaded, setLoaded] = useState<{ path: string; result: Result<Data> }>();
  const [round, setRound] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void request(schema, path, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setLoaded({ path, result });
    });
    return () => controller.abort();
  }, [schema, path, round]);

  return {
    result: loaded?.path === path ? loaded.result : undefined,
    /** Loads the data again. The old data stays until the new data arrives. */
    reload: () => setRound((last) => last + 1),
    replace: (data: Data) => setLoaded({ path, result: { ok: true, data } }),
  };
}
