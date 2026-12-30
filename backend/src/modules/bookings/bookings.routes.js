import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { idempotency } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import * as bookingsController from './bookings.controller.js';
import { bookingIdParamsSchema, listBookingsQuerySchema } from './bookings.schemas.js';

/**
 * Customer bookings, mounted at /api/v1/bookings. No create route: a booking is only ever made by
 * a verified payment (S8-02). All routes see only the caller's own bookings (others 404).
 * GET /:bookingId/ticket (S11-02) works for any of them, however old.
 * POST /:bookingId/cancel (S9-02) needs an Idempotency-Key and takes no body.
 */
export function bookingsRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.CUSTOMER));
  router.get('/', validate({ query: listBookingsQuerySchema }), bookingsController.list);
  router.get('/:bookingId', validate({ params: bookingIdParamsSchema }), bookingsController.get);
  router.get(
    '/:bookingId/refunds',
    validate({ params: bookingIdParamsSchema }),
    bookingsController.listRefunds,
  );
  router.get(
    '/:bookingId/ticket',
    validate({ params: bookingIdParamsSchema }),
    bookingsController.getTicket,
  );
  router.post(
    '/:bookingId/cancel',
    validate({ params: bookingIdParamsSchema }),
    idempotency('bookings:cancel'),
    bookingsController.cancel,
  );
  return router;
}
