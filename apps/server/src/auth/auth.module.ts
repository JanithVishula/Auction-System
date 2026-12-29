import { Module } from '@nestjs/common';
import { CONFIG, DATABASE } from '../infrastructure/tokens.js';
import { createAuth } from './auth.js';

export const AUTH = Symbol('AUTH');

@Module({
  providers: [{ provide: AUTH, useFactory: createAuth, inject: [CONFIG, DATABASE] }],
  exports: [AUTH],
})
export class AuthModule {}
