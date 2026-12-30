import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/common/QueryState';
import { errorMessage } from '@/lib/formErrors';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { Roles } from '@/features/auth/roles';
import { formatPaise } from '@/features/shows/format';
import { PaymentSection } from '@/features/payments/components/PaymentSection';
import { usePayment } from '@/features/payments/hooks/usePayment';
import { formatCountdown } from '../hooks/useCountdown';
import { reservationMessages } from '../messages';

const seatName = (seat) => `${seat.rowLabel}${seat.seatNumber}`;

const ENDED_TEXT = {
  EXPIRED: 'Your hold has expired and the seats are back on sale.',
  CANCELLED: 'Your hold was released.',
  CONFIRMED: 'These seats are booked.',
};

/**
 * The countdown for screen readers: read out once a minute and in the last 30 seconds, not every
 * second.
 */
function timeLeftText(msLeft) {
  if (msLeft <= 30000) return 'Less than 30 seconds left to pay for your seats.';
  const minutes = Math.ceil(msLeft / 60000);
  return `About ${minutes} minute${minutes === 1 ? '' : 's'} left to pay for your seats.`;
}

function ErrorLine({ error }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {errorMessage(error, reservationMessages)}
    </p>
  );
}

/**
 * Under the seat map (S6-07): what is picked and the button to hold it, or the live hold with
 * its countdown and a release button, or what happened to a hold that ended.
 * Minimal UI until the full redesign. Paying starts here (S7-04); its result has its own page
 * (S8-09).
 * @param {{ seats: object[], booking: ReturnType<typeof import('../hooks/useShowReservation').useShowReservation> }} props
 */
export function ReservationPanel({ seats, booking }) {
  const { status, user } = useAuth();
  const location = useLocation();
  const { reservation, reservationQuery, reserve, releaseMutation } = booking;
  const payment = usePayment(reservation);

  if (status === 'loading') return null;
  if (status === 'anonymous') {
    const redirect = encodeURIComponent(`${location.pathname}${location.search}`);
    return (
      <p className="text-sm">
        <Link to={`/login?redirect=${redirect}`} className="font-medium underline">
          Sign in
        </Link>{' '}
        to pick seats.
      </p>
    );
  }
  if (user.role !== Roles.CUSTOMER) {
    return <p className="text-sm text-muted-foreground">Only customer accounts can book seats.</p>;
  }

  // A hold we know the id of but have not loaded yet (resumed after SHOW_RESERVATION_EXISTS).
  if (booking.reservationId && !reservation) {
    if (reservationQuery.isError) {
      return (
        <div className="space-y-2">
          <ErrorLine error={reservationQuery.error} />
          <Button variant="outline" onClick={booking.startOver}>
            Pick seats again
          </Button>
        </div>
      );
    }
    return <Loading>Loading your hold…</Loading>;
  }

  if (booking.isActive) {
    return (
      <div className="space-y-2 rounded border p-3">
        <p className="font-medium">
          Held for you: {reservation.seats.map(seatName).join(', ')} ·{' '}
          {formatPaise(reservation.totalPaise)}
        </p>
        <p className="text-sm">
          Time left:{' '}
          <span className="font-mono font-semibold">{formatCountdown(booking.msLeft)}</span>{' '}
          <span className="text-muted-foreground">(reference {reservation.reference})</span>
        </p>
        <p role="status" className="sr-only">
          {timeLeftText(booking.msLeft)}
        </p>
        <PaymentSection payment={payment} canPay />
        {/* Releasing while a payment is under way would only lead to a refund. */}
        <Button
          variant="outline"
          onClick={booking.release}
          disabled={releaseMutation.isPending || payment.busy}
        >
          {releaseMutation.isPending ? 'Releasing…' : 'Release seats'}
        </Button>
        <ErrorLine error={releaseMutation.error} />
      </div>
    );
  }

  if (booking.hasEnded) {
    const text =
      reservation.status === 'ACTIVE'
        ? 'Your hold has run out. Checking with the server…'
        : ENDED_TEXT[reservation.status];
    return (
      <div className="space-y-2 rounded border p-3">
        <p role="status" className="font-medium">
          {text}
        </p>
        {reservation.status !== 'ACTIVE' && (
          <Button variant="outline" onClick={booking.startOver}>
            Pick seats again
          </Button>
        )}
      </div>
    );
  }

  // Only picks the latest seat map still shows as available (it may have changed since).
  const picked = seats.filter(
    (seat) => seat.status === 'AVAILABLE' && booking.selectedSeatIds.has(seat.seatId),
  );
  const total = picked.reduce((sum, seat) => sum + (seat.pricePaise ?? 0), 0);
  return (
    <div className="space-y-2">
      {picked.length === 0 ? (
        <p className="text-sm text-muted-foreground">Tap available seats to pick them.</p>
      ) : (
        <p className="text-sm">
          Selected: {picked.map(seatName).join(', ')} · {formatPaise(total)}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          onClick={() => booking.hold(picked.map((seat) => seat.seatId))}
          disabled={picked.length === 0 || reserve.isPending}
        >
          {reserve.isPending ? 'Holding…' : 'Hold seats'}
        </Button>
        {picked.length > 0 && (
          <Button variant="outline" onClick={booking.clearSelection} disabled={reserve.isPending}>
            Clear
          </Button>
        )}
      </div>
      <ErrorLine error={reserve.error} />
    </div>
  );
}
