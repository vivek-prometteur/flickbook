import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import { createReservationBodySchema } from './reservations.schemas.js';
import * as reservationsController from './reservations.controller.js';

/** Customer seat holds, mounted at /api/v1/reservations. Bearer auth, so no CSRF check. */
export function reservationsRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.CUSTOMER));
  router.post('/', validate({ body: createReservationBodySchema }), reservationsController.create);
  return router;
}
