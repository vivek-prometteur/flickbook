// Role check. Use after authenticate:  router.post('/x', authenticate, authorize(Roles.ADMIN), h)
// The role comes from the access token, so a role change takes effect within 15 minutes (D13,
// the token's lifetime). Theatre scope for THEATRE_STAFF (D12) is checked by the theatre
// module in S11, not here.
import { AppError, ErrorCodes } from '../shared/errors/AppError.js';

/**
 * @param {...string} roles Roles allowed on the route (any one is enough). Use Roles from
 *   users.service.js.
 * @returns {import('express').RequestHandler}
 */
export function authorize(...roles) {
  if (roles.length === 0) throw new Error('authorize() needs at least one role');
  const allowed = new Set(roles);

  return function checkRole(req, res, next) {
    // Wiring mistake (authorize without authenticate): refuse rather than let the request in.
    if (!req.auth) {
      return next(
        new AppError({
          code: ErrorCodes.UNAUTHENTICATED,
          status: 401,
          message: 'Authentication required',
        }),
      );
    }
    if (!allowed.has(req.auth.role)) {
      return next(
        new AppError({
          code: ErrorCodes.FORBIDDEN,
          status: 403,
          message: 'You do not have permission to do this',
        }),
      );
    }
    return next();
  };
}
