import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/common/Pagination';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { formatPaise, localDate, localTime } from '@/features/shows/format';
import { useUrlFilters } from '@/lib/useUrlFilters';
import { listBookings } from '../api/bookingsApi';
import { BookingBadges } from '../components/BookingBadges';

/** The customer's bookings, newest first (S11-04). Minimal UI until the full redesign. */
export function BookingsPage() {
  const [{ page }, update] = useUrlFilters([]);
  const query = useQuery({
    queryKey: ['bookings', 'list', page],
    queryFn: () => listBookings({ page }),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="space-y-4">
      <h1 className="type-page">My bookings</h1>
      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} />}
      {query.data?.bookings.length === 0 && (
        <EmptyState
          action={
            <Button asChild>
              <Link to="/">Find a movie</Link>
            </Button>
          }
        >
          No bookings yet.
        </EmptyState>
      )}
      {query.data?.bookings.length > 0 && (
        <ul className="divide-y rounded border">
          {query.data.bookings.map((booking) => (
            <li key={booking.id} className="space-y-1 p-3">
              <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                <Link to={`/bookings/${booking.id}`} className="font-medium underline">
                  {booking.show.movie.title}
                </Link>
                <span className="font-mono text-sm">{booking.reference}</span>
              </p>
              <p className="text-sm">
                {localDate(booking.show.localStart)} · {localTime(booking.show.localStart)} ·{' '}
                {booking.show.theatre.name}, {booking.show.screen.name}
              </p>
              <p className="text-sm text-muted-foreground">
                {booking.seatCount} seat(s) · {formatPaise(booking.totalPaise)}
              </p>
              <BookingBadges booking={booking} refund={booking.refund} />
            </li>
          ))}
        </ul>
      )}
      <Pagination pagination={query.data?.pagination} onPage={(next) => update({ page: next })} />
    </section>
  );
}
