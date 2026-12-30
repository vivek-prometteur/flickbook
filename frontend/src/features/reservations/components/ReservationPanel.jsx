import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/common/QueryState';
import { seatCategoryName } from '@/lib/catalogue';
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
 * Beside the seat map on a wide screen. Below that a bar that sticks to the bottom of the window
 * while the map is in view; at the end of the map it takes its own place, so it covers no seat.
 * Not on a phone held sideways, where it would leave no room for the map.
 */
function Panel({ children }) {
  return (
    <aside
      aria-label="Your seats"
      className="sticky bottom-0 z-20 -mx-4 space-y-3 border-t bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:-mx-6 md:px-6 lg:top-6 lg:bottom-auto lg:mx-0 lg:self-start lg:rounded-lg lg:border lg:p-5 max-lg:[@media(max-height:30rem)]:static"
    >
      {children}
    </aside>
  );
}

/** Each seat with its price, and the fee; only where there is room for a list. */
function PriceList({ seats, feePaise }) {
  return (
    <ul className="hidden space-y-1 border-y py-3 text-sm lg:block">
      {seats.map((seat) => (
        <li key={seat.seatId} className="flex justify-between gap-4">
          <span>
            <span className="font-medium">{seatName(seat)}</span>{' '}
            <span className="text-muted-foreground">{seatCategoryName(seat.category)}</span>
          </span>
          <span className="tabular-nums">{formatPaise(seat.pricePaise)}</span>
        </li>
      ))}
      {feePaise > 0 && (
        <li className="flex justify-between gap-4 text-muted-foreground">
          <span>Convenience fee</span>
          <span className="tabular-nums">{formatPaise(feePaise)}</span>
        </li>
      )}
    </ul>
  );
}

/** What will be paid, fee included. The server computes the charge itself (D9). */
function Total({ ticketsPaise, feePaise }) {
  return (
    <p>
      <span className="text-lg font-semibold tabular-nums">
        {formatPaise(ticketsPaise + feePaise)}
      </span>
      {feePaise > 0 && (
        <span className="block text-xs text-muted-foreground">
          incl. {formatPaise(feePaise)} convenience fee
        </span>
      )}
    </p>
  );
}

/**
 * With the seat map (S6-07): what is picked and the button to hold it, or the live hold with
 * its countdown and a release button, or what happened to a hold that ended.
 * Paying starts here (S7-04); its result has its own page
 * (S8-09).
 * @param {{ seats: object[], booking: ReturnType<typeof import('../hooks/useShowReservation').useShowReservation>,
 *   feePaisePerTicket: number }} props
 */
export function ReservationPanel({ seats, booking, feePaisePerTicket }) {
  const { status, user } = useAuth();
  const location = useLocation();
  const { reservation, reservationQuery, reserve, releaseMutation } = booking;
  const payment = usePayment(reservation);

  if (status === 'loading') return null;
  if (status === 'anonymous') {
    const redirect = encodeURIComponent(`${location.pathname}${location.search}`);
    return (
      <Panel>
        <div className="flex items-center justify-between gap-4 lg:flex-col lg:items-stretch">
          <p>Sign in to pick seats.</p>
          <Button asChild>
            <Link to={`/login?redirect=${redirect}`}>Sign in</Link>
          </Button>
        </div>
      </Panel>
    );
  }
  if (user.role !== Roles.CUSTOMER) {
    return (
      <Panel>
        <p className="text-sm text-muted-foreground">Only customer accounts can book seats.</p>
      </Panel>
    );
  }

  // A hold we know the id of but have not loaded yet (resumed after SHOW_RESERVATION_EXISTS).
  if (booking.reservationId && !reservation) {
    return (
      <Panel>
        {reservationQuery.isError ? (
          <>
            <ErrorLine error={reservationQuery.error} />
            <Button variant="outline" onClick={booking.startOver}>
              Pick seats again
            </Button>
          </>
        ) : (
          <Loading>Loading your hold…</Loading>
        )}
      </Panel>
    );
  }

  if (booking.isActive) {
    const heldFeePaise = reservation.seats.length * feePaisePerTicket;
    return (
      <Panel>
        <div className="flex items-start justify-between gap-4 lg:flex-col lg:gap-2">
          <div>
            <p className="text-sm text-muted-foreground">
              Held for you: {reservation.seats.map(seatName).join(', ')}
            </p>
            <Total ticketsPaise={reservation.totalPaise} feePaise={heldFeePaise} />
          </div>
          <p className="shrink-0 text-sm">
            <span className="text-muted-foreground">Time left</span>{' '}
            <span className="text-base font-semibold tabular-nums">
              {formatCountdown(booking.msLeft)}
            </span>
          </p>
        </div>
        <p role="status" className="sr-only">
          {timeLeftText(booking.msLeft)}
        </p>
        <PriceList seats={reservation.seats} feePaise={heldFeePaise} />
        <div className="flex items-start justify-between gap-3 lg:flex-col lg:items-stretch">
          <PaymentSection payment={payment} canPay />
          {/* Releasing while a payment is under way would only lead to a refund. */}
          <Button
            variant="outline"
            onClick={booking.release}
            disabled={releaseMutation.isPending || payment.busy}
          >
            {releaseMutation.isPending ? 'Releasing…' : 'Release seats'}
          </Button>
        </div>
        <ErrorLine error={releaseMutation.error} />
        <p className="hidden text-xs text-muted-foreground lg:block">
          Reference {reservation.reference}
        </p>
      </Panel>
    );
  }

  if (booking.hasEnded) {
    const text =
      reservation.status === 'ACTIVE'
        ? 'Your hold has run out. Checking with the server…'
        : ENDED_TEXT[reservation.status];
    return (
      <Panel>
        <p role="status" className="font-medium">
          {text}
        </p>
        {reservation.status !== 'ACTIVE' && (
          <Button variant="outline" onClick={booking.startOver}>
            Pick seats again
          </Button>
        )}
      </Panel>
    );
  }

  // Only picks the latest seat map still shows as available (it may have changed since).
  const picked = seats.filter(
    (seat) => seat.status === 'AVAILABLE' && booking.selectedSeatIds.has(seat.seatId),
  );
  const ticketsPaise = picked.reduce((sum, seat) => sum + (seat.pricePaise ?? 0), 0);
  const feePaise = picked.length * feePaisePerTicket;
  return (
    <Panel>
      <div className="flex items-center justify-between gap-4 lg:flex-col lg:items-stretch">
        <div role="status" className="min-w-0">
          {picked.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tap available seats to pick them.</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Selected: {picked.map(seatName).join(', ')}
              </p>
              <Total ticketsPaise={ticketsPaise} feePaise={feePaise} />
            </>
          )}
        </div>
        {picked.length > 0 && <PriceList seats={picked} feePaise={feePaise} />}
        <div className="flex shrink-0 gap-2 lg:flex-col">
          {picked.length > 0 && (
            <Button
              variant="ghost"
              onClick={booking.clearSelection}
              disabled={reserve.isPending}
              className="lg:order-last"
            >
              Clear
            </Button>
          )}
          <Button
            onClick={() => booking.hold(picked.map((seat) => seat.seatId))}
            disabled={picked.length === 0 || reserve.isPending}
          >
            {reserve.isPending ? 'Holding…' : 'Hold seats'}
          </Button>
        </div>
      </div>
      <ErrorLine error={reserve.error} />
    </Panel>
  );
}
