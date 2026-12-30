import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { LoadError, Loading } from '@/components/common/QueryState';
import { getErrorCode } from '@/lib/axios';
import { getBooking } from '../api/bookingsApi';
import { BookingBadges } from '../components/BookingBadges';
import { BookingRefund } from '../components/BookingRefund';
import { BookingSummary } from '../components/BookingSummary';
import { CancelBooking } from '../components/CancelBooking';
import { Ticket } from '../components/Ticket';
import { useBookingRefund } from '../hooks/useBookingRefund';

const NOT_FOUND_CODES = ['BOOKING_NOT_FOUND', 'VALIDATION_ERROR'];

/**
 * One booking as sold, however old (S11-04): ticket, seats and amounts, the refund, and the way to
 * cancel it. Minimal UI until the full redesign.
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
  const { reference, show, seats, ...amounts } = booking;
  return (
    <article className="space-y-6">
      <Link to="/bookings" className="text-sm underline">
        ← My bookings
      </Link>
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">{show.movie.title}</h1>
        <BookingBadges booking={booking} refund={refund} />
      </div>
      {cancelled ? (
        <section aria-label="Refund" role="status" className="space-y-2">
          <BookingRefund bookingId={booking.id} />
        </section>
      ) : (
        <Ticket booking={booking} />
      )}
      <BookingSummary reference={reference} show={show} seats={seats} amounts={amounts} />
      <CancelBooking booking={booking} />
    </article>
  );
}
