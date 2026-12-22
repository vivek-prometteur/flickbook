import { Router } from 'express';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { idempotency } from '../../middleware/idempotency.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import { createReservationBodySchema } from './reservations.schemas.js';
import * as reservationsController from './reservations.controller.js';

/**
 * Customer seat holds, mounted at /api/v1/reservations. Bearer auth, so no CSRF check.
 * POST is rate limited per user (S5-04, R17): every attempt counts and the limiter runs before
 * validation, so a flood of bad requests is stopped too. It then needs an Idempotency-Key
 * (S5-05): a retry with the same key and body gets the first response back, never a second
 * hold.
 */
export function reservationsRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.CUSTOMER));
  router.post(
    '/',
    createRateLimiter({
      name: 'reservations:create:user',
      limit: env.RESERVATION_RATE_LIMIT,
      windowSeconds: env.RESERVATION_RATE_LIMIT_WINDOW_SECONDS,
      keyBy: 'user',
    }),
    validate({ body: createReservationBodySchema }),
    idempotency('reservations:create'),
    reservationsController.create,
  );
  return router;
}
