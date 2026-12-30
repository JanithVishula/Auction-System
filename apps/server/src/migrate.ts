import { loadConfig } from './config.js';
import { applyMigrations } from './database/migrations.js';

await applyMigrations(loadConfig());
console.log('The database is up to date.');
