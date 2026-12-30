import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { FieldError } from '@/components/common/FieldError';
import { LoadError, Loading } from '@/components/common/QueryState';
import { BookingSummary } from '@/features/bookings/components/BookingSummary';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { newUuid } from '@/lib/uuid';
import { Facts } from '../components/Facts';
import { PageHeader } from '../components/PageHeader';
import { ADMIN_MESSAGES } from '../messages';
import { PaymentHistory, RawStatus, RefundCell } from './parts';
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
      <PageHeader
        title={`Booking ${reference}`}
        back={{ to: '/admin/bookings', name: 'Bookings' }}
      />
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
      <div className="max-w-3xl rounded-lg border bg-card p-4">
        <BookingSummary reference={reference} show={show} seats={seats} amounts={booking} />
      </div>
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
              idempotencyKey: newUuid(),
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
                <label key={value} className="flex items-center gap-2 pointer-coarse:py-3">
                  <input
                    type="radio"
                    value={value}
                    {...register('refund', { required: 'Choose what is refunded' })}
                  />
                  {text}
                </label>
              ))}
              <FieldError error={errors.refund} />
            </fieldset>
          )}
        </ReasonForm>
      )}
      <PaymentHistory history={payment.history} />
    </article>
  );
}
