import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Config } from '../config.js';
import { createPostgres } from '../infrastructure/postgres.js';

/** Applies every migration that this database has not had yet. */
export async function applyMigrations(config: Config): Promise<void> {
  const postgres = createPostgres(config);
  try {
    await migrate(drizzle(postgres), {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
  } finally {
    await postgres.end();
  }
}
