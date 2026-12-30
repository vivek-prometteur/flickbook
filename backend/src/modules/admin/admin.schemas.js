import { z } from 'zod';
import { AuditActions, AuditEntities } from '../audit/audit.service.js';
import { BookingStatus } from '../bookings/bookings.service.js';
import { PaymentStatus } from '../payments/payments.service.js';

const paging = {
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
};
/** Empty, as from an untouched form field, means no filter. */
const optional = (schema) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());
const search = optional(z.string().trim().min(1).max(254));

export const listBookingsQuerySchema = z.object({
  search,
  status: optional(z.enum(Object.values(BookingStatus))),
  ...paging,
});

export const listPaymentsQuerySchema = z.object({
  search,
  status: optional(z.enum(Object.values(PaymentStatus))),
  ...paging,
});

export const listAuditLogsQuerySchema = z.object({
  action: optional(z.enum(Object.values(AuditActions))),
  entityType: optional(z.enum(Object.values(AuditEntities))),
  entityId: optional(z.string().trim().min(1).max(64)),
  actorUserId: optional(z.uuid()),
  ...paging,
});

export const bookingIdParamsSchema = z.object({ bookingId: z.uuid() });
export const paymentIdParamsSchema = z.object({ paymentId: z.uuid() });
export const refundIdParamsSchema = z.object({ refundId: z.uuid() });

// Stored in audit_logs.reason; every override must say why.
const reason = z.string().trim().min(3).max(500);

export const overrideBodySchema = z.object({ reason });

export const cancelBookingBodySchema = z.object({
  reason,
  // true: everything paid goes back (as D10). false: the tickets only (as D8). No default: the
  // admin decides each time.
  refundFee: z.boolean(),
});
