import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './api.module.js';
import type { Config } from './config.js';
import { CONFIG } from './infrastructure/tokens.js';

const app = await NestFactory.create(ApiModule);
app.setGlobalPrefix('api');
app.enableShutdownHooks();

const { API_PORT } = app.get<Config>(CONFIG);
await app.listen(API_PORT, '127.0.0.1');
new Logger('Api').log(`Ready at http://localhost:${API_PORT}/api/health`);
