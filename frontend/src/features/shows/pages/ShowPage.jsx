import { useQuery } from '@tanstack/react-query';
import { useLocation, useParams } from 'react-router';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { LoadError, Loading } from '@/components/common/QueryState';
import { getErrorCode } from '@/lib/axios';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { Roles } from '@/features/auth/roles';
import { ReservationPanel } from '@/features/reservations/components/ReservationPanel';
import { useShowReservation } from '@/features/reservations/hooks/useShowReservation';
import { getSeatMap, getShow } from '../api/showsApi';
import { ShowHeader } from '../components/ShowHeader';
import { ShowSeatMap } from '../components/ShowSeatMap';
import { SeatMapSkeleton } from '../components/ShowSkeletons';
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
  const isCustomer = status === 'authenticated' && user.role === Roles.CUSTOMER;
  const booking = useShowReservation(showId, { isCustomer });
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

  if (show.isPending) return <Loading />;
  if (show.isError) {
    if (NOT_FOUND_CODES.includes(getErrorCode(show.error))) return <NotFoundPage />;
    return <LoadError query={show} />;
  }

  const canPick =
    isCustomer && show.data.bookable && !booking.isRestoring && booking.reservationId === null;
  const hasPanel = show.data.bookable || Boolean(booking.reservationId);
  const mySeatIds = booking.isActive
    ? new Set(booking.reservation.seats.map((seat) => seat.seatId))
    : undefined;

  return (
    <article className="space-y-6">
      <ShowHeader show={show.data} search={search} />

      <section className="space-y-2">
        <h2 className="type-section">Seats</h2>
        {seatMap.isPending && <Loading skeleton={<SeatMapSkeleton />}>Loading seats…</Loading>}
        {seatMap.isError && <LoadError query={seatMap} />}
        {seatMap.isSuccess && (
          <div
            className={cn(
              'space-y-6',
              hasPanel && 'lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-8 lg:space-y-0',
            )}
          >
            <ShowSeatMap
              seats={seatMap.data.seats}
              selectedSeatIds={booking.selectedSeatIds}
              mySeatIds={mySeatIds}
              onToggleSeat={canPick ? booking.toggleSeat : undefined}
            />
            {hasPanel && (
              <ReservationPanel
                seats={seatMap.data.seats}
                booking={booking}
                feePaisePerTicket={show.data.convenienceFeePaisePerTicket}
              />
            )}
          </div>
        )}
      </section>
    </article>
  );
}
