import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { Button } from '@/components/ui/button';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { PageHeader } from '../components/PageHeader';
import { NumberCell, Table } from '../components/Table';
import { RawStatus } from './parts';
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
      <PageHeader title="Reconciliation queue">
        <Button
          variant="outline"
          size="sm"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          Refresh
        </Button>
      </PageHeader>

      <section className="space-y-2">
        <h2 className="type-section">Payments ({paymentsTotal})</h2>
        <p className="text-sm text-muted-foreground">
          Unclear or wrong payments, and captured ones without a booking or refund. Open one to see
          its history and to close it.
        </p>
        {payments.length === 0 ? (
          <EmptyState>No payments wait for a person.</EmptyState>
        ) : (
          <PaymentsTable payments={payments} />
        )}
        {paymentsTotal > payments.length && <p>Only the oldest {payments.length} are shown.</p>}
      </section>

      <section className="space-y-2">
        <h2 className="type-section">Refunds ({refundsTotal})</h2>
        <p className="text-sm text-muted-foreground">
          FAILED ones are still tried again by themselves; the others wait for a person.
        </p>
        {refunds.length === 0 ? (
          <EmptyState>No refunds are stuck.</EmptyState>
        ) : (
          <Table
            label="Refunds"
            columns={[
              'Refund',
              'Status',
              { name: 'Amount', number: true },
              'Booking',
              { name: 'Attempts', number: true },
              'Created',
              'Action',
            ]}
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
                <NumberCell>{formatPaise(refund.amountPaise)}</NumberCell>
                <td className="font-mono whitespace-nowrap">{refund.bookingReference ?? '–'}</td>
                <NumberCell>{refund.attempts}</NumberCell>
                <td className="whitespace-nowrap">{formatInstant(refund.createdAt)}</td>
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
