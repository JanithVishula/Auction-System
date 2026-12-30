import {
  createParamDecorator,
  HttpStatus,
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { ApiError } from '../http/api-error.js';
import type { Auth } from './auth.js';
import { AUTH } from './auth.module.js';

export type User = Auth['$Infer']['Session']['user'];

type SignedInRequest = Request & { user?: User };

/** Lets only signed-in users through, and never suspended ones. */
@Injectable()
export class SignedInGuard implements CanActivate {
  constructor(@Inject(AUTH) private readonly auth: Auth) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<SignedInRequest>();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session) {
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'SIGN_IN_REQUIRED', 'Sign in first');
    }
    if (session.user.suspendedAt) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'SUSPENDED', 'Your account is suspended');
    }
    request.user = session.user;
    return true;
  }
}

export function mustHaveConfirmedEmail(user: User, before: string): void {
  if (user.emailVerified) return;
  throw new ApiError(
    HttpStatus.FORBIDDEN,
    'EMAIL_NOT_CONFIRMED',
    `Confirm your email address before ${before}`,
  );
}

/** The signed-in user. Only works on routes that use SignedInGuard. */
export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext): User => {
  const { user } = context.switchToHttp().getRequest<SignedInRequest>();
  if (!user) throw new Error('CurrentUser needs SignedInGuard');
  return user;
});
