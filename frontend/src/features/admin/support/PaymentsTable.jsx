import { Link } from 'react-router';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { NumberCell, Table } from '../components/Table';
import { RawStatus, RefundCell } from './parts';

/** @param {{ payments: object[] }} props */
export function PaymentsTable({ payments }) {
  return (
    <Table
      label="Payments"
      columns={[
        'Payment',
        'Status',
        { name: 'Amount', number: true },
        'Customer',
        'Booking',
        'Refund',
        'Created',
      ]}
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
          <NumberCell>{formatPaise(payment.amountPaise)}</NumberCell>
          <td>{payment.user.email}</td>
          <td>
            {payment.booking ? (
              <Link
                to={`/admin/bookings/${payment.booking.id}`}
                className="font-mono whitespace-nowrap underline"
              >
                {payment.booking.reference}
              </Link>
            ) : (
              '–'
            )}
          </td>
          <td>
            <RefundCell refund={payment.refund} />
          </td>
          <td className="whitespace-nowrap">{formatInstant(payment.createdAt)}</td>
        </tr>
      ))}
    </Table>
  );
}
