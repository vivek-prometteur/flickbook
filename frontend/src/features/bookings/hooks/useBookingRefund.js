import { useQuery } from '@tanstack/react-query';
import { getBookingRefunds } from '../api/bookingsApi';

const REFUND_POLL_MS = 15 * 1000;

/**
 * The refund of one of the customer's cancelled bookings, read again until the money is back.
 * @param {string} bookingId
 * @param {{ enabled?: boolean }} [options] enabled: the booking is cancelled
 * @returns {object | undefined} undefined: none, or not loaded
 */
export function useBookingRefund(bookingId, { enabled = true } = {}) {
  const refunds = useQuery({
    queryKey: ['bookings', bookingId, 'refunds'],
    queryFn: () => getBookingRefunds(bookingId),
    enabled,
    refetchInterval: ({ state }) =>
      state.data?.[0]?.status === 'SUCCEEDED' ? false : REFUND_POLL_MS,
  });
  return refunds.data?.[0];
}
