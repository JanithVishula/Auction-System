import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadConfig } from './config.js';
import { createPostgres } from './infrastructure/postgres.js';

// Applies every migration that this database has not had yet.
const postgres = createPostgres(loadConfig());
try {
  await migrate(drizzle(postgres), {
    migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)),
  });
  console.log('The database is up to date.');
} finally {
  await postgres.end();
}
