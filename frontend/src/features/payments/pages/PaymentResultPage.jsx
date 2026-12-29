import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { getBooking, getBookingRefunds } from '@/features/bookings/api/bookingsApi';
import { BookingSummary } from '@/features/bookings/components/BookingSummary';
import { CancelBooking } from '@/features/bookings/components/CancelBooking';
import { RefundTimeline } from '@/features/bookings/components/RefundTimeline';
import { getReservation } from '@/features/reservations/api/reservationsApi';
import { formatCountdown, useCountdown } from '@/features/reservations/hooks/useCountdown';
import { getShow } from '@/features/shows/api/showsApi';
import { formatPaise } from '@/features/shows/format';
import { PaymentSection } from '../components/PaymentSection';
import { usePayment } from '../hooks/usePayment';
import { usePaymentResult } from '../hooks/usePaymentResult';
import { paymentMessages, pendingText, refundReasonText, refundStatusText } from '../messages';

/** The booking as sold, with the way to cancel it. */
function BookingDetails({ bookingId }) {
  const booking = useQuery({
    queryKey: ['bookings', bookingId],
    queryFn: () => getBooking(bookingId),
  });
  if (booking.isPending) return <p>Loading your booking…</p>;
  if (booking.isError) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">
          The booking details could not be loaded. {errorMessage(booking.error)}
        </p>
        <Button variant="outline" onClick={() => booking.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const { reference, show, seats, ...amounts } = booking.data;
  return (
    <div className="space-y-6">
      <BookingSummary reference={reference} show={show} seats={seats} amounts={amounts} />
      <CancelBooking booking={booking.data} />
    </div>
  );
}

/** While there is no booking: what the payment is for, from the hold. Extra, so errors are quiet. */
function HoldSummary({ payment, reservation }) {
  const show = useQuery({
    queryKey: ['shows', 'detail', reservation.showId],
    queryFn: () => getShow(reservation.showId),
  });
  return (
    <BookingSummary
      reference={reservation.reference}
      show={show.data}
      seats={reservation.seats}
      amounts={{ ...payment, totalPaise: payment.amountPaise }}
    />
  );
}

/** A failed payment can be tried again while the hold lasts. */
function RetryPayment({ reservation }) {
  const attempt = usePayment(reservation);
  const msLeft = useCountdown(reservation.status === 'ACTIVE' ? reservation.expiresAt : null);
  if (reservation.status !== 'ACTIVE' || msLeft === 0) {
    return <p className="text-sm">Your seats are no longer held.</p>;
  }
  return (
    <div className="space-y-2">
      <p className="text-sm">
        Your seats are still held for{' '}
        <span className="font-mono font-semibold">{formatCountdown(msLeft)}</span>.
      </p>
      <PaymentSection payment={attempt} canPay label="Try paying again" />
    </div>
  );
}

/** Why the money goes back, how far it is and how much. */
function RefundInfo({ refund }) {
  return (
    <>
      <p>{refundReasonText[refund.reason] ?? refundReasonText.BOOKING_FAILED}</p>
      <p className="font-medium">
        {refundStatusText[refund.status] ?? refundStatusText.PENDING}{' '}
        {formatPaise(refund.amountPaise)}
      </p>
    </>
  );
}

const REFUND_POLL_MS = 15 * 1000;

/**
 * A cancelled booking's refund with its timeline (S9-06), refreshed until the money is back. The
 * payment's own copy is shown until the timeline is loaded, and when it cannot be.
 */
function BookingRefund({ payment }) {
  const refunds = useQuery({
    queryKey: ['bookings', payment.bookingId, 'refunds'],
    queryFn: () => getBookingRefunds(payment.bookingId),
    refetchInterval: ({ state }) =>
      state.data?.[0]?.status === 'SUCCEEDED' ? false : REFUND_POLL_MS,
  });
  const refund = refunds.data?.[0];
  return (
    <>
      <RefundInfo refund={refund ?? payment.refund} />
      {refund && <RefundTimeline timeline={refund.timeline} />}
    </>
  );
}

function PaymentResult({ paymentId, fromCheckout }) {
  const { payment, view, error, pollStopped, checkAgain } = usePaymentResult(paymentId, {
    fromCheckout,
  });
  const reservationId = payment?.reservationId;
  const reservation = useQuery({
    queryKey: ['reservations', reservationId],
    queryFn: () => getReservation(reservationId),
    enabled: Boolean(reservationId) && !payment?.bookingId,
  });

  if (error) {
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(error, paymentMessages)}
      </p>
    );
  }
  if (!payment) return <p>Loading…</p>;

  const { refund } = payment;
  return (
    <section className="space-y-6">
      <div role="status" className="space-y-2">
        {view === 'pending' && (
          <>
            <h1 className="text-2xl font-bold tracking-tight">Confirming your booking…</h1>
            <p>{pendingText[payment.status] ?? pendingText.PENDING}</p>
          </>
        )}
        {view === 'confirmed' && (
          <h1 className="text-2xl font-bold tracking-tight">Your booking is confirmed</h1>
        )}
        {view === 'cancelled' && (
          <>
            <h1 className="text-2xl font-bold tracking-tight">Your booking is cancelled</h1>
            <BookingRefund payment={payment} />
          </>
        )}
        {view === 'refund' && (
          <>
            <h1 className="text-2xl font-bold tracking-tight">Your seats could not be booked</h1>
            <RefundInfo refund={refund} />
          </>
        )}
        {view === 'failed' && (
          <>
            <h1 className="text-2xl font-bold tracking-tight">The payment did not go through</h1>
            {/* A failure report does not prove no charge happened (spec §9.1). */}
            <p>If money was taken anyway, it will be confirmed or refunded.</p>
          </>
        )}
      </div>

      {view === 'pending' && pollStopped && (
        <div className="space-y-2">
          <p className="text-sm">
            This is taking longer than usual. You can leave this page: a payment that went through
            is never lost, it will be confirmed or refunded.
          </p>
          <Button variant="outline" onClick={checkAgain}>
            Check again
          </Button>
        </div>
      )}
      {view === 'failed' && reservation.data && <RetryPayment reservation={reservation.data} />}

      {payment.bookingId ? (
        <BookingDetails bookingId={payment.bookingId} />
      ) : (
        reservation.data && <HoldSummary payment={payment} reservation={reservation.data} />
      )}

      {(view === 'refund' || view === 'failed') && reservation.data && (
        <Link to={`/shows/${reservation.data.showId}`} className="text-sm underline">
          Back to the show
        </Link>
      )}
    </section>
  );
}

/**
 * What became of a payment (S8-09): pending, confirmed with its booking, cancelled, refund
 * initiated, or failed. Everything comes from the server, so a reload or a shared bookmark shows the same.
 * Minimal UI until the full redesign.
 */
export function PaymentResultPage() {
  const { paymentId } = useParams();
  const { state } = useLocation();
  return (
    <PaymentResult
      key={paymentId}
      paymentId={paymentId}
      fromCheckout={Boolean(state?.fromCheckout)}
    />
  );
}
