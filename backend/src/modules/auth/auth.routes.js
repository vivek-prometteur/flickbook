import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAllowedOrigin } from '../../middleware/requireAllowedOrigin.js';
import { validate } from '../../middleware/validate.js';
import { loginBodySchema, registerBodySchema } from './auth.schemas.js';
import { requireCsrfToken } from './csrf.js';
import * as authController from './auth.controller.js';

/**
 * R18: every POST checks Origin. Register/login also get it to stop login CSRF (being signed in
 * to an attacker's account); they cannot carry a CSRF token because no session exists yet.
 * Refresh and logout, which act on the cookie, also need the X-CSRF-Token header.
 * Rate limits are added in S2-07.
 * @param {{ allowedOrigins: string[] }} options Same list as CORS.
 */
export function authRoutes({ allowedOrigins }) {
  const router = Router();
  const originCheck = requireAllowedOrigin(allowedOrigins);

  router.post(
    '/register',
    originCheck,
    validate({ body: registerBodySchema }),
    authController.register,
  );
  router.post('/login', originCheck, validate({ body: loginBodySchema }), authController.login);
  router.post('/refresh', originCheck, requireCsrfToken, authController.refresh);
  router.post('/logout', originCheck, requireCsrfToken, authController.logout);
  router.get('/me', authenticate, authController.me);
  return router;
}
