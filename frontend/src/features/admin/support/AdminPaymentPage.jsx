import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { LoadError, Loading } from '@/components/common/QueryState';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { ADMIN_MESSAGES } from '../messages';
import { ClosePayment } from './ClosePayment';
import { Facts, PaymentHistory, RawStatus, RefundCell } from './parts';
import { getPayment } from './supportApi';

/** One payment with everything recorded about it and its refund. */
export function AdminPaymentPage() {
  const { paymentId } = useParams();
  const query = useQuery({
    queryKey: ['admin', 'payments', paymentId],
    queryFn: () => getPayment(paymentId),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError query={query} messages={ADMIN_MESSAGES} />;

  const payment = query.data;
  return (
    <article className="space-y-6">
      <Link to="/admin/payments" className="text-sm underline">
        ← Payments
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">Payment</h1>
      <Facts
        rows={[
          ['Status', <RawStatus>{payment.status}</RawStatus>],
          ['Amount', formatPaise(payment.amountPaise)],
          ['Customer', `${payment.user.fullName} (${payment.user.email})`],
          [
            'Booking',
            payment.booking && (
              <Link to={`/admin/bookings/${payment.booking.id}`} className="font-mono underline">
                {payment.booking.reference}
              </Link>
            ),
          ],
          ['Refund', <RefundCell refund={payment.refund} />],
          ['Razorpay order', payment.gatewayOrderId],
          ['Razorpay payment', payment.gatewayPaymentId],
          ['Our id', payment.id],
          ['Created', formatInstant(payment.createdAt)],
          ['Last change', formatInstant(payment.updatedAt)],
        ]}
      />
      <ClosePayment payment={payment} />
      <PaymentHistory history={payment.history} />
    </article>
  );
}
