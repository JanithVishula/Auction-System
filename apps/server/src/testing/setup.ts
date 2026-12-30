import type { TestProject } from 'vitest/node';
import { loadConfig } from '../config.js';
import { resetTestServices } from './reset.js';

/** Vitest runs this once before the integration tests. */
export default async function setup({ config }: TestProject): Promise<void> {
  // Vitest gives `env` to the tests but not to this function.
  await resetTestServices(loadConfig({ ...process.env, ...config.env }));
}
