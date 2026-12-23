import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createPaymentOrder, getPayment, verifyPayment } from '../api/paymentsApi';
import { openCheckout } from '../razorpayCheckout';

const POLL_MS = 2000;
// After this long without a final status, stop polling and offer "Check again".
const POLL_LIMIT_MS = 2 * 60 * 1000;
const UNSETTLED = ['CREATED', 'PENDING'];

const paymentKey = (paymentId) => ['payments', paymentId];
const reservationKey = (reservationId) => ['reservations', reservationId];

/**
 * Paying for one reservation (S7-04; spec §9.1: the UI never declares success itself).
 * phase:
 * - 'idle': nothing running (or Checkout was closed without paying: `dismissed`);
 * - 'starting': asking the server for the order, then loading Checkout;
 * - 'checkout': Razorpay Checkout is open;
 * - 'confirming': Checkout reported a payment; the server's payment status is polled and shown
 *   as is until it is final (or POLL_LIMIT_MS passes: `pollStopped`, the customer can check again).
 * The verify call (S7-05) is only a hint for the server; if it fails, polling still decides.
 * @param {{ id: string, reference: string } | null} reservation
 */
export function usePayment(reservation) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState('idle');
  const [paymentId, setPaymentId] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [checkoutLoadFailed, setCheckoutLoadFailed] = useState(false);
  const [pollStartedAt, setPollStartedAt] = useState(null);
  const [pollStopped, setPollStopped] = useState(false);

  // A different hold (or none) starts from scratch: the last hold's payment is not this one's.
  const reservationId = reservation?.id ?? null;
  const [forReservationId, setForReservationId] = useState(reservationId);
  if (forReservationId !== reservationId) {
    setForReservationId(reservationId);
    setPhase('idle');
    setPaymentId(null);
    setDismissed(false);
    setCheckoutLoadFailed(false);
    setPollStartedAt(null);
    setPollStopped(false);
  }

  const paymentQuery = useQuery({
    queryKey: paymentKey(paymentId),
    queryFn: () => getPayment(paymentId),
    enabled: phase === 'confirming' && paymentId !== null,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status && !UNSETTLED.includes(status)) return false;
      return pollStopped ? false : POLL_MS;
    },
  });
  const payment = paymentQuery.data ?? null;
  const settled = payment !== null && !UNSETTLED.includes(payment.status);

  // Stop polling after POLL_LIMIT_MS; the customer can ask again.
  useEffect(() => {
    if (phase !== 'confirming' || settled || pollStopped || pollStartedAt === null) return;
    const timer = setTimeout(
      () => setPollStopped(true),
      Math.max(0, pollStartedAt + POLL_LIMIT_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [phase, settled, pollStopped, pollStartedAt]);

  // A final payment status may change the hold (Sprint 8 confirms it into a booking).
  useEffect(() => {
    if (settled && reservationId) {
      queryClient.invalidateQueries({ queryKey: reservationKey(reservationId) });
    }
  }, [settled, reservationId, queryClient]);

  function confirm(id, response) {
    setPhase('confirming');
    setPollStartedAt(Date.now());
    setPollStopped(false);
    verifyPayment({
      paymentId: id,
      razorpayOrderId: response.razorpay_order_id,
      razorpayPaymentId: response.razorpay_payment_id,
      razorpaySignature: response.razorpay_signature,
    }).catch(() => {
      // Only a hint; the payment status from the server decides (S7-05 not built yet).
    });
  }

  const start = useMutation({
    mutationFn: () => createPaymentOrder(reservation.id),
    onSuccess: async ({ payment: created, checkout }) => {
      setPaymentId(created.id);
      queryClient.setQueryData(paymentKey(created.id), created);
      try {
        await openCheckout({
          checkout,
          description: `Seats ${reservation.reference}`,
          onPaid: (response) => confirm(created.id, response),
          onDismiss: () => {
            setDismissed(true);
            setPhase('idle');
          },
        });
        setPhase('checkout');
      } catch {
        setCheckoutLoadFailed(true);
        setPhase('idle');
      }
    },
    onError: () => setPhase('idle'),
  });

  // The last hold's refusal (e.g. RESERVATION_NOT_ACTIVE) is not about the next one.
  const resetStart = start.reset;
  useEffect(() => resetStart(), [reservationId, resetStart]);

  function pay() {
    if (!reservation) return;
    setDismissed(false);
    setCheckoutLoadFailed(false);
    setPhase('starting');
    start.mutate();
  }

  function checkAgain() {
    setPollStopped(false);
    setPollStartedAt(Date.now());
    paymentQuery.refetch();
  }

  return {
    phase,
    payment,
    settled,
    dismissed,
    pollStopped: pollStopped && !settled,
    error: start.error, // the server refused to start the payment (axios error)
    checkoutLoadFailed, // Razorpay's checkout.js could not be loaded
    busy: phase === 'starting' || phase === 'checkout' || (phase === 'confirming' && !settled),
    pay,
    checkAgain,
  };
}
