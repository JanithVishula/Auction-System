import { toNodeHandler } from 'better-auth/node';
import type { Request, Response } from 'express';
import type { Auth } from './auth.js';

/** Carries the caller's network address to Better Auth. */
export const ADDRESS_HEADER = 'x-client-address';

export function createAuthHandler(auth: Auth) {
  const handle = toNodeHandler(auth);
  return (request: Request, response: Response) => {
    // Always overwritten, because a caller can send any header they like. Hosting behind
    // a proxy would need that proxy's address header here instead.
    request.headers[ADDRESS_HEADER] = request.socket.remoteAddress ?? 'unknown';
    return handle(request, response);
  };
}
