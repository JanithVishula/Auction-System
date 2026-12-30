import type { Problem } from '@auction/contracts';
import { ruleSetSchema } from '@auction/engine';
import { toProblems } from '../http/problems.js';

interface Settings {
  status: string;
  startAt: Date | null;
  endAt: Date | null;
  rules: unknown;
}

/** Everything that must be fixed before people can see and bid on an auction. */
export function checkAuction({ status, startAt, endAt, rules }: Settings, now: Date): Problem[] {
  const problems: Problem[] = [];

  if (startAt === null && status !== 'draft') {
    // For a draft, an empty start means "as soon as it is published".
    problems.push({ path: 'startAt', message: 'Choose a start time' });
  } else if (startAt !== null && startAt <= now) {
    problems.push({ path: 'startAt', message: 'The start time has passed' });
  }

  if (endAt === null) {
    problems.push({ path: 'endAt', message: 'Choose an end time' });
  } else if (endAt <= now) {
    problems.push({ path: 'endAt', message: 'The end time has passed' });
  } else if (startAt !== null && endAt <= startAt) {
    problems.push({ path: 'endAt', message: 'The end time must be after the start time' });
  }

  const result = ruleSetSchema.safeParse(rules);
  return result.success ? problems : [...problems, ...toProblems(result.error, 'rules')];
}
