import type { Problem } from '@auction/contracts';
import type { z } from 'zod';

/** Lists what Zod found, with paths such as "rules.format.startPrice". */
export const toProblems = (error: z.ZodError, ...parents: string[]): Problem[] =>
  error.issues.map(({ path, message }) => ({ path: [...parents, ...path].join('.'), message }));
