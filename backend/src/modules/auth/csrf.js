// Signed double-submit CSRF token (R18) for /auth/refresh and /auth/logout.
//
// The token is HMAC-SHA256(CSRF_SECRET, refresh token). The server sets it in the readable
// fb_csrf cookie; our web app copies it into the X-CSRF-Token header. Another site cannot read
// that cookie, and cannot compute the token because the refresh token is HttpOnly, so it cannot
// send a matching header. Because the token is derived from the refresh token, it rotates with
// every refresh and nothing is stored in the database.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { readRefreshCookie } from './sessionCookies.js';

export const CSRF_HEADER_NAME = 'X-CSRF-Token';

/** @param {string} refreshToken */
export function csrfTokenFor(refreshToken) {
  return createHmac('sha256', env.CSRF_SECRET).update(refreshToken).digest('base64url');
}

/**
 * Constant-time check that the header matches the token for this refresh token.
 * @param {string} refreshToken
 * @param {string | undefined} headerValue
 */
export function isValidCsrfToken(refreshToken, headerValue) {
  if (!headerValue) return false;
  const expected = Buffer.from(csrfTokenFor(refreshToken));
  const actual = Buffer.from(headerValue);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Requires a valid X-CSRF-Token when a refresh cookie is present. With no refresh cookie there
 * is no session to abuse: refresh answers 401 and logout is a no-op, so the request goes on.
 * A failure does not clear the cookies, so a forged request cannot log the user out.
 * @type {import('express').RequestHandler}
 */
export function requireCsrfToken(req, res, next) {
  const refreshToken = readRefreshCookie(req);
  if (!refreshToken || isValidCsrfToken(refreshToken, req.get(CSRF_HEADER_NAME))) return next();

  req.log?.warn('Request refused: missing or invalid CSRF token');
  return next(
    new AppError({
      code: ErrorCodes.CSRF_FAILED,
      status: 403,
      message: 'Request blocked by CSRF protection',
    }),
  );
}
