import { PageTitle } from '@/components/common/PageTitle';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { LoadError, Loading } from '@/components/common/QueryState';
import { getErrorCode } from '@/lib/axios';
import { getBooking } from '../api/bookingsApi';
import { BookingBadges } from '../components/BookingBadges';
import { BookingDetails } from '../components/BookingDetails';
import { BookingRefund } from '../components/BookingRefund';
import { useBookingRefund } from '../hooks/useBookingRefund';

const NOT_FOUND_CODES = ['BOOKING_NOT_FOUND', 'VALIDATION_ERROR'];

/**
 * One booking as sold, however old (S11-04): ticket, seats and amounts, the refund, and the way to
 * cancel it.
 */
export function BookingDetailPage() {
  const { bookingId } = useParams();
  const query = useQuery({
    queryKey: ['bookings', bookingId],
    queryFn: () => getBooking(bookingId),
    retry: (count, error) => !NOT_FOUND_CODES.includes(getErrorCode(error)) && count < 2,
  });
  const cancelled = query.data?.status === 'CANCELLED';
  const refund = useBookingRefund(bookingId, { enabled: cancelled });

  if (query.isPending) return <Loading>Loading your booking…</Loading>;
  if (query.isError) {
    if (NOT_FOUND_CODES.includes(getErrorCode(query.error))) return <NotFoundPage />;
    return <LoadError query={query} />;
  }
  const booking = query.data;
  return (
    <article className="space-y-6">
      <Link
        to="/bookings"
        className="inline-flex items-center gap-1.5 py-2 text-sm text-muted-foreground hover:text-foreground hover:underline pointer-coarse:py-3"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        My bookings
      </Link>
      <div className="space-y-2">
        <PageTitle>{`Booking: ${booking.show.movie.title}`}</PageTitle>
        <h1 className="type-page break-words">{booking.show.movie.title}</h1>
        <BookingBadges booking={booking} refund={refund} />
      </div>
      {cancelled && (
        <section
          aria-label="Refund"
          role="status"
          className="max-w-xl space-y-2 rounded-lg border bg-card p-5"
        >
          {refund ? <BookingRefund bookingId={booking.id} /> : <p>Checking your refund…</p>}
        </section>
      )}
      <BookingDetails booking={booking} />
    </article>
  );
}
