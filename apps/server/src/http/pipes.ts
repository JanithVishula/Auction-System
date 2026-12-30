import { HttpStatus, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { ApiError } from './api-error.js';
import { toProblems } from './problems.js';

/** Checks a request's body or query and lists every problem with its path, such as "rules.format.startPrice". */
export class InputPipe<Output> implements PipeTransform<unknown, Output> {
  constructor(private readonly schema: z.ZodType<Output>) {}

  transform(input: unknown): Output {
    const result = this.schema.safeParse(input);
    if (result.success) return result.data;
    throw new ApiError(HttpStatus.BAD_REQUEST, 'INVALID_INPUT', 'Some fields are not valid', {
      problems: toProblems(result.error),
    });
  }
}

/** An ID that PostgreSQL could not even read cannot belong to anything. */
export class IdPipe implements PipeTransform<string, string> {
  transform(id: string): string {
    if (z.uuid().safeParse(id).success) return id;
    throw new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Not found');
  }
}
