import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { LoadError, Loading } from '@/components/common/QueryState';
import { BookingSummary } from '@/features/bookings/components/BookingSummary';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { ADMIN_MESSAGES } from '../messages';
import { Facts, PaymentHistory, RawStatus, RefundCell } from './parts';
import { ReasonForm } from './ReasonForm';
import { cancelBooking, getBooking } from './supportApi';

/**
 * One booking for support. It is never edited in place: the only override is to cancel it, which
 * refunds it (S11-06).
 */
export function AdminBookingPage() {
  const { bookingId } = useParams();
  const query = useQuery({
    queryKey: ['admin', 'bookings', bookingId],
    queryFn: () => getBooking(bookingId),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError query={query} messages={ADMIN_MESSAGES} />;

  const { reference, show, seats, user, ticket, payment, ...booking } = query.data;
  return (
    <article className="space-y-6">
      <Link to="/admin/bookings" className="text-sm underline">
        ← Bookings
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">Booking {reference}</h1>
      <Facts
        rows={[
          ['Status', <RawStatus>{booking.status}</RawStatus>],
          ['Customer', `${user.fullName} (${user.email})`],
          ['Show status', show.status],
          [
            'Ticket',
            ticket &&
              `${ticket.status}${ticket.scannedAt ? `, scanned ${formatInstant(ticket.scannedAt)}` : ''}`,
          ],
          [
            'Payment',
            <Link to={`/admin/payments/${payment.id}`} className="underline">
              {payment.status} {formatPaise(payment.amountPaise)}
            </Link>,
          ],
          ['Refund', <RefundCell refund={payment.refund} />],
        ]}
      />
      <BookingSummary reference={reference} show={show} seats={seats} amounts={booking} />
      {booking.status === 'CONFIRMED' && (
        <ReasonForm
          label="Cancel and refund"
          submitLabel="Cancel this booking"
          explanation="The seats are released, the ticket stops working and the customer gets the refund and an email. This cannot be undone."
          onSubmit={({ reason, refund }) =>
            cancelBooking({
              bookingId,
              reason,
              refundFee: refund === 'all',
              idempotencyKey: crypto.randomUUID(),
            })
          }
        >
          {({ register, errors }) => (
            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium">Refund</legend>
              {[
                ['all', `Everything paid: ${formatPaise(booking.totalPaise)}`],
                ['tickets', `Tickets only, without the fee: ${formatPaise(booking.subtotalPaise)}`],
              ].map(([value, text]) => (
                <label key={value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    value={value}
                    {...register('refund', { required: 'Choose what is refunded' })}
                  />
                  {text}
                </label>
              ))}
              {errors.refund && (
                <p role="alert" className="text-destructive">
                  {errors.refund.message}
                </p>
              )}
            </fieldset>
          )}
        </ReasonForm>
      )}
      <PaymentHistory history={payment.history} />
    </article>
  );
}
