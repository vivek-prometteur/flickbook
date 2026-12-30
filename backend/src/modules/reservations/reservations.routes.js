import { Router } from 'express';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { idempotency } from '../../middleware/idempotency.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import {
  createReservationBodySchema,
  liveReservationsQuerySchema,
  reservationIdParamsSchema,
} from './reservations.schemas.js';
import * as reservationsController from './reservations.controller.js';

/**
 * Customer seat holds, mounted at /api/v1/reservations. Bearer auth, so no CSRF check.
 * POST is rate limited per user (S5-04, R17): every attempt counts and the limiter runs before
 * validation, so a flood of bad requests is stopped too. It then needs an Idempotency-Key
 * (S5-05): a retry with the same key and body gets the first response back, never a second
 * hold.
 * GET / lists the caller's live holds for one show, so a client can resume after a reload (UI-2).
 * GET and DELETE /:reservationId (S5-07) see only the caller's own reservations (others 404).
 * DELETE is idempotent by itself (releasing a released hold changes nothing), so it needs no
 * Idempotency-Key.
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
  router.get(
    '/',
    validate({ query: liveReservationsQuerySchema }),
    reservationsController.listLive,
  );
  router.get(
    '/:reservationId',
    validate({ params: reservationIdParamsSchema }),
    reservationsController.get,
  );
  router.delete(
    '/:reservationId',
    validate({ params: reservationIdParamsSchema }),
    reservationsController.release,
  );
  return router;
}
