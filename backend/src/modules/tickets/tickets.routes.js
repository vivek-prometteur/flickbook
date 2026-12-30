import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import * as ticketsController from './tickets.controller.js';
import { scanTicketBodySchema } from './tickets.schemas.js';

/**
 * Mounted at /api/v1/tickets. THEATRE_STAFF only (D12); the theatre is checked in the service.
 * No Idempotency-Key: a repeated scan must be refused, that is the point of it. The customer
 * reads the ticket at /bookings/:bookingId/ticket.
 */
export function ticketsRoutes() {
  const router = Router();
  router.post(
    '/scan',
    authenticate,
    authorize(Roles.THEATRE_STAFF),
    validate({ body: scanTicketBodySchema }),
    ticketsController.scan,
  );
  return router;
}
