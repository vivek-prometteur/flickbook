import { Link } from 'react-router';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { RawStatus, RefundCell, Table } from './parts';

/** @param {{ payments: object[] }} props */
export function PaymentsTable({ payments }) {
  return (
    <Table
      label="Payments"
      columns={['Payment', 'Status', 'Amount', 'Customer', 'Booking', 'Refund', 'Created']}
    >
      {payments.map((payment) => (
        <tr key={payment.id}>
          <td>
            <Link to={`/admin/payments/${payment.id}`} className="font-mono underline">
              {payment.gatewayPaymentId ?? payment.gatewayOrderId ?? payment.id}
            </Link>
          </td>
          <td>
            <RawStatus>{payment.status}</RawStatus>
          </td>
          <td>{formatPaise(payment.amountPaise)}</td>
          <td>{payment.user.email}</td>
          <td>
            {payment.booking ? (
              <Link to={`/admin/bookings/${payment.booking.id}`} className="font-mono underline">
                {payment.booking.reference}
              </Link>
            ) : (
              '–'
            )}
          </td>
          <td>
            <RefundCell refund={payment.refund} />
          </td>
          <td>{formatInstant(payment.createdAt)}</td>
        </tr>
      ))}
    </Table>
  );
}
