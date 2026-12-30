import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { idempotency } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import * as adminController from './admin.controller.js';
import {
  bookingIdParamsSchema,
  cancelBookingBodySchema,
  listAuditLogsQuerySchema,
  listBookingsQuerySchema,
  listPaymentsQuerySchema,
  overrideBodySchema,
  paymentIdParamsSchema,
  refundIdParamsSchema,
} from './admin.schemas.js';

// The support screens (S11-05) and overrides (S11-06), all ADMIN only. Every override needs a
// reason and writes an audit row. The third override, rescheduling a show, is PATCH
// /admin/shows/:showId (S4-07).

function adminRouter() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  return router;
}

/** /api/v1/admin/bookings */
export function adminBookingsRoutes() {
  const router = adminRouter();
  router.get('/', validate({ query: listBookingsQuerySchema }), adminController.listBookings);
  router.get(
    '/:bookingId',
    validate({ params: bookingIdParamsSchema }),
    adminController.getBooking,
  );
  router.post(
    '/:bookingId/cancel',
    validate({ params: bookingIdParamsSchema, body: cancelBookingBodySchema }),
    idempotency('admin:bookings:cancel'),
    adminController.cancelBooking,
  );
  return router;
}

/** /api/v1/admin/payments */
export function adminPaymentsRoutes() {
  const router = adminRouter();
  router.get('/', validate({ query: listPaymentsQuerySchema }), adminController.listPayments);
  router.get(
    '/:paymentId',
    validate({ params: paymentIdParamsSchema }),
    adminController.getPayment,
  );
  // A second click finds it closed (409), so it needs no Idempotency-Key.
  router.post(
    '/:paymentId/close',
    validate({ params: paymentIdParamsSchema, body: overrideBodySchema }),
    adminController.closePayment,
  );
  return router;
}

/** /api/v1/admin/refunds */
export function adminRefundsRoutes() {
  const router = adminRouter();
  router.post(
    '/:refundId/retry',
    validate({ params: refundIdParamsSchema, body: overrideBodySchema }),
    adminController.retryRefund,
  );
  return router;
}

/** /api/v1/admin/reconciliation */
export function adminReconciliationRoutes() {
  const router = adminRouter();
  router.get('/', adminController.getReconciliationQueue);
  return router;
}

/** /api/v1/admin/audit-logs */
export function adminAuditLogsRoutes() {
  const router = adminRouter();
  router.get('/', validate({ query: listAuditLogsQuerySchema }), adminController.listAuditLogs);
  return router;
}
