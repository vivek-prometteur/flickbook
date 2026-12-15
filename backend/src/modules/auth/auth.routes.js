import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { loginBodySchema, registerBodySchema } from './auth.schemas.js';
import * as authController from './auth.controller.js';

// Rate limits for these routes are added in S2-07; CSRF + Origin check on /refresh and
// /logout in S2-05.
export function authRoutes() {
  const router = Router();
  router.post('/register', validate({ body: registerBodySchema }), authController.register);
  router.post('/login', validate({ body: loginBodySchema }), authController.login);
  router.post('/refresh', authController.refresh);
  router.post('/logout', authController.logout);
  router.get('/me', authenticate, authController.me);
  return router;
}
