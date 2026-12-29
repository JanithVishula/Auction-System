import { z } from 'zod';

const serviceState = z.enum(['up', 'down']);

/** Response of GET /api/health. */
export const healthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  postgres: serviceState,
  redis: serviceState,
});

export type Health = z.infer<typeof healthSchema>;
