import { PageTitle } from '@/components/common/PageTitle';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/common/Pagination';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { formatPaise, localDate, localTime } from '@/features/shows/format';
import { useUrlFilters } from '@/lib/useUrlFilters';
import { listBookings } from '../api/bookingsApi';
import { BookingBadges } from '../components/BookingBadges';
import { BookingListSkeleton } from '../components/BookingListSkeleton';

/** The customer's bookings, newest first (S11-04, UI-5-01). The whole card opens the ticket. */
export function BookingsPage() {
  const [{ page }, update] = useUrlFilters([]);
  const query = useQuery({
    queryKey: ['bookings', 'list', page],
    queryFn: () => listBookings({ page }),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="max-w-3xl space-y-6">
      <PageTitle>My bookings</PageTitle>
      <h1 className="type-page">My bookings</h1>
      {query.isPending && (
        <Loading skeleton={<BookingListSkeleton />}>Loading your bookings…</Loading>
      )}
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
        <ul className="space-y-4">
          {query.data.bookings.map((booking) => (
            <li
              key={booking.id}
              className="relative space-y-3 rounded-lg border bg-card p-4 break-words transition-[background-color,border-color] hover:border-input hover:bg-accent sm:p-5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="type-section min-w-0">
                  {/* The link covers the card; its focus outline goes around the card too. */}
                  <Link
                    to={`/bookings/${booking.id}`}
                    className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring"
                  >
                    {booking.show.movie.title}
                  </Link>
                </h2>
                <span className="font-mono text-sm text-muted-foreground">{booking.reference}</span>
              </div>
              <div>
                <p className="font-medium tabular-nums">
                  {localDate(booking.show.localStart)}, {localTime(booking.show.localStart)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {booking.show.theatre.name} · {booking.show.screen.name}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <BookingBadges booking={booking} refund={booking.refund} />
                <p className="text-sm tabular-nums">
                  {booking.seatCount} {booking.seatCount === 1 ? 'seat' : 'seats'} ·{' '}
                  {formatPaise(booking.totalPaise)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination
        pagination={query.data?.pagination}
        onPage={(next) => {
          update({ page: next });
          window.scrollTo(0, 0);
        }}
      />
    </section>
  );
}
