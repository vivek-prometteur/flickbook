import { Router } from 'express';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/authenticate.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { requireAllowedOrigin } from '../../middleware/requireAllowedOrigin.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import { deleteAccountBodySchema, loginBodySchema, registerBodySchema } from './auth.schemas.js';
import { requireCsrfToken } from './csrf.js';
import * as authController from './auth.controller.js';

/**
 * Middleware order on each POST:
 * 1. Origin check (R18). Register/login get it too, to stop login CSRF; they cannot carry a
 *    CSRF token because no session exists yet. Runs first so forged cross-site requests do
 *    not use up the victim's rate-limit allowance.
 * 2. Per-IP rate limit (S2-07).
 * 3. Body validation, then the per-account (email) rate limit, which needs the valid email.
 * 4. Refresh and logout, which act on the cookie, also need the X-CSRF-Token header.
 * Refresh has no per-account limit: its tokens are 256-bit random values that cannot be
 * guessed, and it carries no email to key on.
 * @param {{ allowedOrigins: string[] }} options Same list as CORS.
 */
export function authRoutes({ allowedOrigins }) {
  const router = Router();
  const originCheck = requireAllowedOrigin(allowedOrigins);
  const windowSeconds = env.AUTH_RATE_LIMIT_WINDOW_SECONDS;
  const limiter = (name, limit, keyBy, countFailuresOnly) =>
    createRateLimiter({ name, limit, windowSeconds, keyBy, countFailuresOnly });

  router.post(
    '/register',
    originCheck,
    limiter('auth:register:ip', env.AUTH_REGISTER_IP_LIMIT, 'ip'),
    validate({ body: registerBodySchema }),
    limiter('auth:register:account', env.AUTH_REGISTER_ACCOUNT_LIMIT, 'account'),
    authController.register,
  );
  router.post(
    '/login',
    originCheck,
    limiter('auth:login:ip', env.AUTH_LOGIN_IP_LIMIT, 'ip'),
    validate({ body: loginBodySchema }),
    limiter('auth:login:account', env.AUTH_LOGIN_ACCOUNT_LIMIT, 'account', true),
    authController.login,
  );
  router.post(
    '/refresh',
    originCheck,
    limiter('auth:refresh:ip', env.AUTH_REFRESH_IP_LIMIT, 'ip'),
    requireCsrfToken,
    authController.refresh,
  );
  router.post('/logout', originCheck, requireCsrfToken, authController.logout);
  router.get('/me', authenticate, authController.me);
  // S11-07. Customers only: an admin or staff account is given another role first, so that nobody
  // removes the last admin. Failed passwords are limited like failed logins, per user.
  router.delete(
    '/me',
    originCheck,
    authenticate,
    authorize(Roles.CUSTOMER),
    limiter('auth:delete:user', env.AUTH_LOGIN_ACCOUNT_LIMIT, 'user', true),
    validate({ body: deleteAccountBodySchema }),
    authController.deleteMe,
  );
  return router;
}
