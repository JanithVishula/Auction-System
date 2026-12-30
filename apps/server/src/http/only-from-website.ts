import type { NextFunction, Request, Response } from 'express';

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Refuses changes sent by other websites, which could otherwise use a visitor's sign-in cookie. */
export function onlyFromWebsite(websiteUrl: string) {
  const website = new URL(websiteUrl).origin;
  return (request: Request, response: Response, next: NextFunction) => {
    if (READ_ONLY.has(request.method) || request.headers.origin === website) return next();
    response
      .status(403)
      .json({ code: 'WRONG_ORIGIN', message: 'Use the website to make changes', data: {} });
  };
}
