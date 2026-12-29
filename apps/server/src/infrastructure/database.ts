import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import * as schema from '../database/schema.js';

export function createDatabase(postgres: Pool) {
  return drizzle(postgres, { schema });
}

export type Database = ReturnType<typeof createDatabase>;
