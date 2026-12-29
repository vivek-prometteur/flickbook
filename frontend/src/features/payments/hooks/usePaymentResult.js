import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getErrorCode } from '@/lib/axios';
import { getPayment } from '../api/paymentsApi';

const POLL_MS = 2000;
// After this long without an end, stop polling and offer "Check again".
const POLL_LIMIT_MS = 2 * 60 * 1000;
// Straight after Checkout reported a payment, FAILED can be the news of an earlier attempt on the
// same order that the capture is about to correct. Offering "pay again" then could charge twice.
const SETTLING_MS = 10 * 1000;

export const PAYMENT_NOT_FOUND_CODES = ['PAYMENT_NOT_FOUND', 'VALIDATION_ERROR'];

/** The payment has reached its end: a booking or a refund (both once a booking is cancelled). */
const hasEnded = (payment) => Boolean(payment?.bookingId || payment?.refund);

function viewOf(payment, settling) {
  if (!payment) return null;
  if (payment.bookingId) return payment.refund ? 'cancelled' : 'confirmed';
  if (payment.refund) return 'refund';
  if (['FAILED', 'CANCELLED'].includes(payment.status) && !settling) return 'failed';
  return 'pending'; // also SUCCEEDED while the booking is still being confirmed
}

/**
 * Follows one payment on the server until it is booked or refunded (S8-09). `view` is chosen
 * from the server's answer only: 'pending', 'confirmed', 'cancelled' (booked, then
 * cancelled, S9-02), 'refund' or 'failed'. A failed payment is still polled: a late capture can
 * turn it into a booking or a refund.
 * State belongs to one payment: mount the user of this hook with key={paymentId}.
 * @param {string} paymentId
 * @param {{ fromCheckout?: boolean }} [options] fromCheckout: Checkout just reported a payment.
 */
export function usePaymentResult(paymentId, { fromCheckout = false } = {}) {
  const queryClient = useQueryClient();
  const [settling, setSettling] = useState(fromCheckout);
  const [pollStopped, setPollStopped] = useState(false);

  const query = useQuery({
    queryKey: ['payments', paymentId],
    queryFn: () => getPayment(paymentId),
    staleTime: 0,
    refetchInterval: ({ state }) => {
      if (pollStopped || hasEnded(state.data)) return false;
      return PAYMENT_NOT_FOUND_CODES.includes(getErrorCode(state.error)) ? false : POLL_MS;
    },
  });
  const payment = query.data ?? null;
  const ended = hasEnded(payment);

  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => setSettling(false), SETTLING_MS);
    return () => clearTimeout(timer);
  }, [settling]);

  useEffect(() => {
    if (ended || pollStopped) return;
    const timer = setTimeout(() => setPollStopped(true), POLL_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [ended, pollStopped]);

  // The end of a payment changes its hold and the seat map; both are cached by other pages.
  useEffect(() => {
    if (!ended) return;
    queryClient.invalidateQueries({ queryKey: ['reservations'] });
    queryClient.invalidateQueries({ queryKey: ['shows', 'seats'] });
  }, [ended, queryClient]);

  return {
    payment,
    view: viewOf(payment, settling),
    error: payment ? null : query.error, // a failed poll keeps the last answer on screen
    pollStopped: pollStopped && !ended,
    checkAgain: () => {
      setPollStopped(false);
      query.refetch();
    },
  };
}
