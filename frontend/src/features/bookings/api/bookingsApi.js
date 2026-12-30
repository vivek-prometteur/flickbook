import { api } from '@/lib/axios';

/** The customer's own booking: show, seats and prices as sold (S8-09). */
export async function getBooking(bookingId) {
  const { data } = await api.get(`/bookings/${bookingId}`);
  return data.data.booking;
}

/** One page of the customer's bookings, newest first (S11-04). */
export async function listBookings({ page }) {
  const { data } = await api.get('/bookings', { params: { page, pageSize: 10 } });
  return data.data;
}

/** The ticket of the customer's own booking, however old (S11-02). */
export async function getTicket(bookingId) {
  const { data } = await api.get(`/bookings/${bookingId}/ticket`);
  return data.data.ticket;
}

/** The refunds of the customer's own booking with their timeline (S9-06): none or one. */
export async function getBookingRefunds(bookingId) {
  const { data } = await api.get(`/bookings/${bookingId}/refunds`);
  return data.data.refunds;
}

/**
 * Cancels a whole booking (S9-02). A retry of the same attempt must send the same key (R3).
 * @param {{ bookingId: string, idempotencyKey: string }} params
 * @returns {Promise<{ booking: object, refund: object }>}
 */
export async function cancelBooking({ bookingId, idempotencyKey }) {
  const { data } = await api.post(`/bookings/${bookingId}/cancel`, undefined, {
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return data.data;
}
