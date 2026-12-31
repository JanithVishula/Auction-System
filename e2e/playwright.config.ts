import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));

const API_PORT = '3100';
const WEB_URL = 'http://localhost:5174';

// Separate ports, database and Redis, so the tests can run beside `npm run dev`.
const env = {
  POSTGRES_DB: 'auction_browser_test',
  REDIS_DB: '2',
  API_PORT,
  WEB_URL,
  UPLOADS_DIR: join(tmpdir(), 'auction-browser-test-photos'),
};
const node = 'node --enable-source-maps --env-file=.env';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const server = { cwd, env, reuseExistingServer: false };

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results',
  // Some tests follow a whole auction, from draft to result.
  timeout: 90_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL: WEB_URL,
    // Uses the Chrome that is already installed.
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      ...server,
      command: `${node} apps/server/dist/testing/prepare.js && ${node} apps/server/dist/api.js`,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
    },
    {
      ...server,
      command: `${node} apps/server/dist/worker.js`,
      wait: { stdout: /Ready/ },
    },
    {
      ...server,
      // The built website, as visitors would get it. It also sends /api to the API.
      command: 'npm run build -w @auction/web && npm run preview -w @auction/web -- --port 5174',
      url: WEB_URL,
    },
  ],
});
