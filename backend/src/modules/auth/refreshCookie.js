// Refresh-token cookie (R18): HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth.
// HttpOnly keeps it away from page JavaScript; the path means the browser sends it only to
// auth endpoints. Browsers accept Secure cookies on http://localhost, so local dev works.
// The Origin check and double-submit CSRF token are added in S2-05.

export const REFRESH_COOKIE_NAME = 'fb_refresh';

const cookieOptions = Object.freeze({
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/api/v1/auth',
});

/**
 * @param {import('express').Response} res
 * @param {string} token
 * @param {Date} expiresAt
 */
export function setRefreshCookie(res, token, expiresAt) {
  res.cookie(REFRESH_COOKIE_NAME, token, { ...cookieOptions, expires: expiresAt });
}

/** @param {import('express').Response} res */
export function clearRefreshCookie(res) {
  // Must use the same path and flags as when it was set, or the browser keeps it.
  res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions);
}

/** @param {import('express').Request} req */
export function readRefreshCookie(req) {
  return req.cookies?.[REFRESH_COOKIE_NAME];
}
