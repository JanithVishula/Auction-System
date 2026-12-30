import 'reflect-metadata';
import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './api.module.js';
import type { Auth } from './auth/auth.js';
import { AUTH } from './auth/auth.module.js';
import { createAuthHandler } from './auth/handler.js';

/** Builds the API without starting it, so that tests use exactly the same setup. */
export async function createApi(options: NestApplicationOptions = {}): Promise<INestApplication> {
  const app = await NestFactory.create(ApiModule, options);
  app.setGlobalPrefix('api');
  // Better Auth reads the request itself, so it must come before Nest's body parser.
  app.use('/api/auth', createAuthHandler(app.get<Auth>(AUTH)));
  return app;
}
