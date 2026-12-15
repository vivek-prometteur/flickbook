// Origin check (R18) for cookie-based and credential endpoints. Browsers set the Origin header
// on every POST and page scripts cannot change it, so a request started by another site is
// refused here. A missing Origin (old browser, curl, server-to-server) is refused too: these
// routes are only meant to be called from our own web app.
import { AppError, ErrorCodes } from '../shared/errors/AppError.js';

/**
 * @param {string[]} allowedOrigins Same list as CORS (CORS_ORIGINS), e.g. https://app.<domain>.
 * @returns {import('express').RequestHandler}
 */
export function requireAllowedOrigin(allowedOrigins) {
  // Normalise ("https://app.example.com/" -> "https://app.example.com") so config typos in the
  // trailing slash or letter case do not lock everyone out.
  const allowed = new Set(allowedOrigins.map((value) => new URL(value).origin));

  return function checkOrigin(req, res, next) {
    const origin = req.get('origin');
    if (origin && origin !== 'null' && allowed.has(origin.toLowerCase())) return next();

    req.log?.warn({ origin: origin ?? null }, 'Request refused: origin not allowed');
    return next(
      new AppError({
        code: ErrorCodes.CSRF_FAILED,
        status: 403,
        message: 'Request blocked by CSRF protection',
      }),
    );
  };
}
