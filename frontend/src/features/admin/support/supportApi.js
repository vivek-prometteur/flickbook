import { api } from '@/lib/axios';

// The support screens (S11-05) and overrides (S11-06). Empty filters mean "all".

export const BOOKING_STATUSES = ['CONFIRMED', 'CANCELLED'];
export const PAYMENT_STATUSES = [
  'CREATED',
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'REQUIRES_RECONCILIATION',
];
// Must match the backend's AuditActions and AuditEntities (docs/design/openapi.yaml, AuditEntry).
export const AUDIT_ACTIONS = [
  'user.role_changed',
  'user.deleted',
  'auth.refresh_token_reuse_detected',
  'movie.archived',
  'movie.unarchived',
  'city.deleted',
  'theatre.deleted',
  'screen.deleted',
  'screen.layout_changed',
  'show.rescheduled',
  'show.cancelled',
  'booking.cancelled_by_admin',
  'payment.closed_by_admin',
  'refund.retried_by_admin',
];
export const AUDIT_ENTITIES = [
  'user',
  'movie',
  'city',
  'theatre',
  'screen',
  'show',
  'booking',
  'payment',
  'refund',
];

const get = async (path, params) => (await api.get(path, { params })).data.data;

export const searchBookings = (filters) => get('/admin/bookings', filters);
export const searchPayments = (filters) => get('/admin/payments', filters);
export const listAuditEntries = (filters) => get('/admin/audit-logs', filters);
export const getReconciliationQueue = () => get('/admin/reconciliation');
export const getBooking = async (id) => (await get(`/admin/bookings/${id}`)).booking;
export const getPayment = async (id) => (await get(`/admin/payments/${id}`)).payment;

/**
 * Cancels a confirmed booking and refunds it (S11-06).
 * @param {{ bookingId: string, reason: string, refundFee: boolean, idempotencyKey: string }} params
 */
export async function cancelBooking({ bookingId, reason, refundFee, idempotencyKey }) {
  await api.post(
    `/admin/bookings/${bookingId}/cancel`,
    { reason, refundFee },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
}

/** Closes a payment that waits for a person. @param {{ paymentId: string, reason: string }} p */
export async function closePayment({ paymentId, reason }) {
  await api.post(`/admin/payments/${paymentId}/close`, { reason });
}

/** Sends a stuck refund again. @param {{ refundId: string, reason: string }} params */
export async function retryRefund({ refundId, reason }) {
  await api.post(`/admin/refunds/${refundId}/retry`, { reason });
}
