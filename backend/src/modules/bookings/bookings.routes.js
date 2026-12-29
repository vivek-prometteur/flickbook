import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import * as bookingsController from './bookings.controller.js';
import { bookingIdParamsSchema } from './bookings.schemas.js';

/**
 * Customer bookings, mounted at /api/v1/bookings. Read-only: a booking is only ever created by a
 * verified payment (S8-02). GET /:bookingId (S8-09) sees only the caller's own (others 404).
 */
export function bookingsRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.CUSTOMER));
  router.get('/:bookingId', validate({ params: bookingIdParamsSchema }), bookingsController.get);
  return router;
}
