import { useQuery } from '@tanstack/react-query';
import { CircleCheck } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadError, Loading } from '@/components/common/QueryState';
import { errorMessage } from '@/lib/formErrors';
import { getBooking } from '@/features/bookings/api/bookingsApi';
import { BookingRefund, RefundInfo } from '@/features/bookings/components/BookingRefund';
import { BookingSummary } from '@/features/bookings/components/BookingSummary';
import { CancelBooking } from '@/features/bookings/components/CancelBooking';
import { Ticket } from '@/features/bookings/components/Ticket';
import { getReservation } from '@/features/reservations/api/reservationsApi';
import { formatCountdown, useCountdown } from '@/features/reservations/hooks/useCountdown';
import { getShow } from '@/features/shows/api/showsApi';
import { PayButton, PaymentNotice } from '../components/PaymentSection';
import { PendingPayment } from '../components/PendingPayment';
import { usePayment } from '../hooks/usePayment';
import { usePaymentResult } from '../hooks/usePaymentResult';
import { paymentMessages } from '../messages';

/** The booking as sold with its ticket, and the way to cancel it. */
function BookingDetails({ bookingId }) {
  const booking = useQuery({
    queryKey: ['bookings', bookingId],
    queryFn: () => getBooking(bookingId),
  });
  if (booking.isPending) return <Loading>Loading your booking…</Loading>;
  if (booking.isError) return <LoadError query={booking} />;
  const { reference, show, seats, ...amounts } = booking.data;
  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
      {booking.data.status === 'CONFIRMED' && <Ticket booking={booking.data} />}
      <div className="min-w-0 space-y-6">
        <BookingSummary reference={reference} show={show} seats={seats} amounts={amounts} />
        <CancelBooking booking={booking.data} />
      </div>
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
      <PayButton payment={attempt} label="Try paying again" />
      <PaymentNotice payment={attempt} />
    </div>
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
  if (!payment) return <Loading />;

  const { refund } = payment;
  return (
    <section className="space-y-6">
      <div role="status" className="space-y-2">
        {view === 'pending' && <PendingPayment status={payment.status} stopped={pollStopped} />}
        {view === 'confirmed' && (
          <h1 className="type-page flex items-start gap-3">
            <CircleCheck
              aria-hidden="true"
              className="mt-1 size-6 shrink-0 text-success md:size-7"
            />
            Your booking is confirmed
          </h1>
        )}
        {view === 'cancelled' && (
          <>
            <h1 className="type-page">Your booking is cancelled</h1>
            <BookingRefund bookingId={payment.bookingId} fallback={refund} />
          </>
        )}
        {view === 'refund' && (
          <>
            <h1 className="type-page">Your seats could not be booked</h1>
            <RefundInfo refund={refund} />
          </>
        )}
        {view === 'failed' && (
          <>
            <h1 className="type-page">The payment did not go through</h1>
            {/* A failure report does not prove no charge happened (spec §9.1). */}
            <p>If money was taken anyway, it will be confirmed or refunded.</p>
          </>
        )}
      </div>

      {view === 'pending' && pollStopped && (
        <div className="flex flex-wrap gap-3">
          <Button onClick={checkAgain}>Check again</Button>
          <Button variant="outline" asChild>
            <Link to="/bookings">My bookings</Link>
          </Button>
        </div>
      )}
      {view === 'failed' && reservation.data && <RetryPayment reservation={reservation.data} />}

      {payment.bookingId ? (
        <BookingDetails bookingId={payment.bookingId} />
      ) : (
        reservation.data && <HoldSummary payment={payment} reservation={reservation.data} />
      )}

      {payment.bookingId && (
        <Button variant="outline" asChild>
          <Link to="/bookings">My bookings</Link>
        </Button>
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
