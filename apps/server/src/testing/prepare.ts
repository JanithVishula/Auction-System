import { loadConfig } from '../config.js';
import { resetTestServices } from './reset.js';

// Run before the browser tests.
await resetTestServices(loadConfig());
