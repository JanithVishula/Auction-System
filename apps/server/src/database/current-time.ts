import { sql } from 'drizzle-orm';
import type { Database } from '../infrastructure/database.js';

/** PostgreSQL's clock, so that the API and the worker always agree on the time. */
export async function currentTime(database: Pick<Database, 'execute'>): Promise<Date> {
  const { rows } = await database.execute<{ ms: number }>(
    sql`select (extract(epoch from clock_timestamp()) * 1000)::float8 as ms`,
  );
  if (!rows[0]) throw new Error('PostgreSQL did not return the time');
  return new Date(rows[0].ms);
}
