// Session cookies (R18).
//
// fb_refresh: HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth; host-only (api.<domain>).
//   HttpOnly keeps it away from page JavaScript; the path means the browser sends it only to
//   auth endpoints.
// fb_csrf: NOT HttpOnly, so our web app can read it and echo it in the X-CSRF-Token header.
//   Path=/ and Domain=COOKIE_DOMAIN (when set) so the app at app.<domain> can read it. It holds
//   only HMAC(CSRF_SECRET, refresh token), which is useless without the refresh cookie.
//
// Browsers accept Secure cookies on http://localhost, so local dev works.
import { env } from '../../config/env.js';
import { csrfTokenFor } from './csrf.js';

export const REFRESH_COOKIE_NAME = 'fb_refresh';
export const CSRF_COOKIE_NAME = 'fb_csrf';

const refreshCookieOptions = Object.freeze({
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/api/v1/auth',
});

const csrfCookieOptions = Object.freeze({
  httpOnly: false,
  secure: true,
  sameSite: 'lax',
  path: '/',
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
});

/**
 * Sets the refresh cookie and its matching CSRF cookie, with the same expiry.
 * @param {import('express').Response} res
 * @param {string} refreshToken
 * @param {Date} expiresAt
 */
export function setSessionCookies(res, refreshToken, expiresAt) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, { ...refreshCookieOptions, expires: expiresAt });
  res.cookie(CSRF_COOKIE_NAME, csrfTokenFor(refreshToken), {
    ...csrfCookieOptions,
    expires: expiresAt,
  });
}

/** @param {import('express').Response} res */
export function clearSessionCookies(res) {
  // Must use the same path, domain and flags as when set, or the browser keeps the cookie.
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions);
  res.clearCookie(CSRF_COOKIE_NAME, csrfCookieOptions);
}

/** @param {import('express').Request} req */
export function readRefreshCookie(req) {
  return req.cookies?.[REFRESH_COOKIE_NAME];
}
