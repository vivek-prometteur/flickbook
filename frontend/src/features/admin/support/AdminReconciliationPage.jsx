import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { LoadError, Loading } from '@/components/common/QueryState';
import { Button } from '@/components/ui/button';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { RawStatus, Table } from './parts';
import { PaymentsTable } from './PaymentsTable';
import { ReasonForm } from './ReasonForm';
import { getReconciliationQueue, retryRefund } from './supportApi';

function RetryRefund({ refund }) {
  // Razorpay accepted it once: sending it again is not possible (REFUND_NOT_RETRYABLE).
  if (refund.gatewayRefundId) return 'Refund it by hand on the Razorpay Dashboard';
  return (
    <ReasonForm
      label="Send again"
      submitLabel="Send this refund again"
      explanation="Use it once the cause is gone, for example after topping up the Razorpay balance. The customer cannot be refunded twice."
      onSubmit={({ reason }) => retryRefund({ refundId: refund.id, reason })}
    />
  );
}

/** Payments and refunds that the automatic jobs could not finish, oldest first (S11-05). */
export function AdminReconciliationPage() {
  const query = useQuery({
    queryKey: ['admin', 'reconciliation'],
    queryFn: getReconciliationQueue,
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError query={query} />;

  const { payments, paymentsTotal, refunds, refundsTotal } = query.data;
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Reconciliation queue</h1>
        <Button
          variant="outline"
          size="sm"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          Refresh
        </Button>
      </div>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Payments ({paymentsTotal})</h2>
        <p className="text-sm text-muted-foreground">
          Unclear or wrong payments, and captured ones without a booking or refund. Open one to see
          its history and to close it.
        </p>
        {payments.length === 0 ? <p>None.</p> : <PaymentsTable payments={payments} />}
        {paymentsTotal > payments.length && <p>Only the oldest {payments.length} are shown.</p>}
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Refunds ({refundsTotal})</h2>
        <p className="text-sm text-muted-foreground">
          FAILED ones are still tried again by themselves; the others wait for a person.
        </p>
        {refunds.length === 0 ? (
          <p>None.</p>
        ) : (
          <Table
            label="Refunds"
            columns={['Refund', 'Status', 'Amount', 'Booking', 'Attempts', 'Created', 'Action']}
          >
            {refunds.map((refund) => (
              <tr key={refund.id}>
                <td>
                  <Link to={`/admin/payments/${refund.paymentId}`} className="font-mono underline">
                    {refund.gatewayRefundId ?? refund.gatewayPaymentId ?? refund.id}
                  </Link>
                  <br />
                  {refund.reason}
                </td>
                <td>
                  <RawStatus>{refund.status}</RawStatus>
                </td>
                <td>{formatPaise(refund.amountPaise)}</td>
                <td className="font-mono">{refund.bookingReference ?? '–'}</td>
                <td>{refund.attempts}</td>
                <td>{formatInstant(refund.createdAt)}</td>
                <td className="min-w-64">
                  <RetryRefund refund={refund} />
                </td>
              </tr>
            ))}
          </Table>
        )}
        {refundsTotal > refunds.length && <p>Only the oldest {refunds.length} are shown.</p>}
      </section>
    </section>
  );
}
