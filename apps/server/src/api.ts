import { Logger } from '@nestjs/common';
import type { Config } from './config.js';
import { createApi } from './create-api.js';
import { CONFIG } from './infrastructure/tokens.js';

const app = await createApi();
app.enableShutdownHooks();

const { API_PORT } = app.get<Config>(CONFIG);
await app.listen(API_PORT, '127.0.0.1');
new Logger('Api').log(`Ready at http://localhost:${API_PORT}/api/health`);
