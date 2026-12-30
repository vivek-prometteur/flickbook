import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { getErrorCode } from '@/lib/axios';
import { createPaymentOrder, verifyPayment } from '../api/paymentsApi';
import { openCheckout } from '../razorpayCheckout';

/**
 * Starting to pay for one reservation (S7-04; spec §9.1: the UI never declares success itself).
 * phase:
 * - 'idle': nothing running (or Checkout was closed without paying: `dismissed`);
 * - 'starting': asking the server for the order, then loading Checkout;
 * - 'checkout': Razorpay Checkout is open.
 * When Checkout reports a payment, the server is told (S7-05, only a hint) and the customer goes
 * to /payments/:paymentId, which shows what the server says became of it (S8-09).
 * @param {{ id: string, reference: string } | null} reservation
 */
export function usePayment(reservation) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const requesting = useRef(false); // two clicks before the button is drawn as disabled
  const [phase, setPhase] = useState('idle');
  const [dismissed, setDismissed] = useState(false);
  const [checkoutLoadFailed, setCheckoutLoadFailed] = useState(false);

  // A different hold (or none) starts from scratch.
  const reservationId = reservation?.id ?? null;
  const [forReservationId, setForReservationId] = useState(reservationId);
  if (forReservationId !== reservationId) {
    setForReservationId(reservationId);
    setPhase('idle');
    setDismissed(false);
    setCheckoutLoadFailed(false);
  }

  function reportPaid(paymentId, response) {
    verifyPayment({
      paymentId,
      razorpayOrderId: response.razorpay_order_id,
      razorpayPaymentId: response.razorpay_payment_id,
      razorpaySignature: response.razorpay_signature,
    }).catch(() => {
      // Only a hint: the webhook and reconciliation settle the payment without it.
    });
    navigate(`/payments/${paymentId}`, { state: { fromCheckout: true } });
  }

  const start = useMutation({
    mutationFn: () => createPaymentOrder(reservation.id),
    onSuccess: async ({ payment, checkout }) => {
      try {
        await openCheckout({
          checkout,
          description: `Seats ${reservation.reference}`,
          onPaid: (response) => reportPaid(payment.id, response),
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
    onError: (error) => {
      setPhase('idle');
      // The hold ended without this page knowing: load it, so that the page says how.
      if (getErrorCode(error) === 'RESERVATION_NOT_ACTIVE') {
        queryClient.invalidateQueries({ queryKey: ['reservations', reservation.id] });
      }
    },
    onSettled: () => {
      requesting.current = false;
    },
  });

  // The last hold's refusal (e.g. RESERVATION_NOT_ACTIVE) is not about the next one.
  const resetStart = start.reset;
  useEffect(() => resetStart(), [reservationId, resetStart]);

  function pay() {
    if (!reservation || phase !== 'idle' || requesting.current) return;
    requesting.current = true;
    setDismissed(false);
    setCheckoutLoadFailed(false);
    setPhase('starting');
    start.mutate();
  }

  return {
    phase,
    dismissed,
    error: start.error, // the server refused to start the payment (axios error)
    checkoutLoadFailed, // Razorpay's checkout.js could not be loaded
    busy: phase !== 'idle',
    pay,
  };
}
