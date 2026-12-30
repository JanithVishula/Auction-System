import { Module } from '@nestjs/common';
import { RateLimiter } from '../infrastructure/rate-limiter.js';
import { CONFIG, DATABASE } from '../infrastructure/tokens.js';
import { createAuth } from './auth.js';

export const AUTH = Symbol('AUTH');

@Module({
  providers: [{ provide: AUTH, useFactory: createAuth, inject: [CONFIG, DATABASE, RateLimiter] }],
  exports: [AUTH],
})
export class AuthModule {}
