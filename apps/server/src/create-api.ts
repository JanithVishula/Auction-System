import 'reflect-metadata';
import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './api.module.js';
import type { Auth } from './auth/auth.js';
import { AUTH } from './auth/auth.module.js';
import { createAuthHandler } from './auth/handler.js';
import type { Config } from './config.js';
import { onlyFromWebsite } from './http/only-from-website.js';
import { CONFIG } from './infrastructure/tokens.js';

/** Builds the API without starting it, so that tests use exactly the same setup. */
export async function createApi(options: NestApplicationOptions = {}): Promise<INestApplication> {
  const app = await NestFactory.create(ApiModule, options);
  app.setGlobalPrefix('api');
  // Better Auth reads the request itself, so it must come before Nest's body parser.
  app.use('/api/auth', createAuthHandler(app.get<Auth>(AUTH)));
  app.use(onlyFromWebsite(app.get<Config>(CONFIG).WEB_URL));
  return app;
}
