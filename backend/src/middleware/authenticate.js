// Requires `Authorization: Bearer <access token>`. On success sets
// req.auth = { userId, role, expiresAt }.
// The role in the token can be up to 15 minutes old (D13); routes that must see the current
// role read the user from the database. Role checks: authorize() in ./authorize.js.
import { verifyAccessToken } from '../modules/auth/accessToken.js';
import { AppError, ErrorCodes } from '../shared/errors/AppError.js';

function unauthenticated() {
  return new AppError({
    code: ErrorCodes.UNAUTHENTICATED,
    status: 401,
    message: 'Authentication required',
  });
}

/** @type {import('express').RequestHandler} */
export function authenticate(req, res, next) {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return next(unauthenticated());

  try {
    req.auth = verifyAccessToken(token);
  } catch {
    // Missing, malformed, wrongly signed and expired tokens all get the same answer.
    return next(unauthenticated());
  }
  return next();
}
