import { api } from '@/lib/axios';

/** The customer's own booking: show, seats and prices as sold (S8-09). */
export async function getBooking(bookingId) {
  const { data } = await api.get(`/bookings/${bookingId}`);
  return data.data.booking;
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
