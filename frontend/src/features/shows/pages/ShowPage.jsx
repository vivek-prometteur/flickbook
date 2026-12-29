import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { getErrorCode } from '@/lib/axios';
import { errorMessage } from '@/lib/formErrors';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { Roles } from '@/features/auth/roles';
import { ReservationPanel } from '@/features/reservations/components/ReservationPanel';
import { useShowReservation } from '@/features/reservations/hooks/useShowReservation';
import { getSeatMap, getShow } from '../api/showsApi';
import { ShowSeatMap } from '../components/ShowSeatMap';
import { localDate, localTime } from '../format';
import { useLiveSeatMap } from '../hooks/useLiveSeatMap';

const NOT_FOUND_CODES = ['SHOW_NOT_FOUND', 'VALIDATION_ERROR'];
// A 404 (unknown show, archived movie) or 400 (malformed id) will not change on retry.
const retry = (count, error) => !NOT_FOUND_CODES.includes(getErrorCode(error)) && count < 2;

/**
 * Show details and its seat map (S4-10). Customers pick seats and hold them here (S6-07): the
 * map is the only source of availability; the hold and its countdown come from the server. For
 * signed-in visitors the map follows other people's holds and bookings live (S10-03).
 */
export function ShowPage() {
  const { showId } = useParams();
  const { search } = useLocation(); // ?city=, kept for the way back
  const { status, user } = useAuth();
  const booking = useShowReservation(showId);
  const show = useQuery({
    queryKey: ['shows', 'detail', showId],
    queryFn: () => getShow(showId),
    retry,
  });
  const seatMap = useQuery({
    queryKey: ['shows', 'seats', showId],
    queryFn: () => getSeatMap(showId),
    retry,
  });
  useLiveSeatMap(showId, { enabled: status === 'authenticated' && show.isSuccess, seatMap });

  if (show.isPending) return <p>Loading…</p>;
  if (show.isError) {
    if (NOT_FOUND_CODES.includes(getErrorCode(show.error))) return <NotFoundPage />;
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(show.error)}
      </p>
    );
  }

  const { movie, theatre, screen } = show.data;
  const canPick =
    status === 'authenticated' &&
    user.role === Roles.CUSTOMER &&
    show.data.bookable &&
    booking.reservationId === null;
  const mySeatIds = booking.isActive
    ? new Set(booking.reservation.seats.map((seat) => seat.seatId))
    : undefined;

  return (
    <article className="space-y-6">
      <Link
        to={{ pathname: `/movies/${movie.id}`, search }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← {movie.title}
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{movie.title}</h1>
        <p>
          {localDate(show.data.localStart)} · {localTime(show.data.localStart)}–
          {localTime(show.data.localEnd)}{' '}
          <span className="text-xs text-muted-foreground">({show.data.timezone})</span>
        </p>
        <p className="text-sm text-muted-foreground">
          {theatre.name} · {screen.name} · {theatre.address}
        </p>
        {!show.data.bookable && (
          <p className="text-sm font-medium text-destructive">
            {show.data.status === 'CANCELLED'
              ? 'This show has been cancelled.'
              : 'Booking is closed for this show.'}
          </p>
        )}
      </div>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Seats</h2>
        {seatMap.isPending && <p>Loading seats…</p>}
        {seatMap.isError && (
          <p role="alert" className="text-destructive">
            {errorMessage(seatMap.error)}
          </p>
        )}
        {seatMap.isSuccess && (
          <>
            <ShowSeatMap
              seats={seatMap.data.seats}
              selectedSeatIds={booking.selectedSeatIds}
              mySeatIds={mySeatIds}
              onToggleSeat={canPick ? booking.toggleSeat : undefined}
            />
            {(show.data.bookable || booking.reservationId) && (
              <ReservationPanel seats={seatMap.data.seats} booking={booking} />
            )}
          </>
        )}
      </section>
    </article>
  );
}
