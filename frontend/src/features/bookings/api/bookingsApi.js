import { api } from '@/lib/axios';

/** The customer's own booking: show, seats and prices as sold (S8-09). */
export async function getBooking(bookingId) {
  const { data } = await api.get(`/bookings/${bookingId}`);
  return data.data.booking;
}
