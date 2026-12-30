import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

if (existsSync('.env')) process.loadEnvFile('.env');

const INTEGRATION = 'apps/server/src/**/*.integration.test.ts';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['{apps,packages}/*/src/**/*.test.{ts,tsx}'],
          exclude: [...configDefaults.exclude, INTEGRATION],
        },
      },
      {
        // Needs `npm run services:up`. Uses its own database and Redis number.
        test: {
          name: 'integration',
          include: [INTEGRATION],
          globalSetup: 'apps/server/src/testing/setup.ts',
          env: {
            POSTGRES_DB: 'auction_test',
            REDIS_DB: '1',
            UPLOADS_DIR: join(tmpdir(), 'auction-test-photos'),
          },
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
