import { StatusBadge } from '@/components/common/StatusBadge';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { Table } from '../components/Table';

const TONES = {
  CONFIRMED: 'good',
  SUCCEEDED: 'good',
  CREATED: 'waiting',
  PENDING: 'waiting',
  PROCESSING: 'waiting',
  CANCELLED: 'neutral',
  FAILED: 'bad',
  REQUIRES_RECONCILIATION: 'bad',
};

/** A booking, payment or refund status as the backend names it. */
export function RawStatus({ children }) {
  return <StatusBadge tone={TONES[children]}>{children}</StatusBadge>;
}

/** Status, amount and reason of a refund, or a dash without one. */
export function RefundCell({ refund }) {
  if (!refund) return '–';
  return (
    <>
      <RawStatus>{refund.status}</RawStatus>{' '}
      <span className="whitespace-nowrap tabular-nums">{formatPaise(refund.amountPaise)}</span>{' '}
      <span className="text-muted-foreground">({refund.reason})</span>
    </>
  );
}

/** Recorded data, one "name: value" per line. @param {{ value?: object | null }} props */
export function Recorded({ value }) {
  if (!value) return null;
  return (
    <ul className="min-w-40 font-mono text-xs">
      {Object.entries(value).map(([name, item]) => (
        <li key={name} className="break-words">
          <span className="text-muted-foreground">{name}:</span>{' '}
          {typeof item === 'string' ? item : JSON.stringify(item)}
        </li>
      ))}
    </ul>
  );
}

/** Everything recorded about a payment and its refund, oldest first. */
export function PaymentHistory({ history }) {
  return (
    <section className="space-y-2">
      <h2 className="type-section">History</h2>
      <Table
        label="Payment history"
        columns={['When', 'What', 'Source', 'Event', 'Status', 'Details']}
      >
        {history.map((entry, index) => (
          <tr key={index}>
            <td className="whitespace-nowrap">{formatInstant(entry.at)}</td>
            <td>{entry.of}</td>
            <td>{entry.source}</td>
            <td>{entry.eventType}</td>
            <td>
              {entry.fromStatus ?? '–'} → {entry.toStatus}
            </td>
            <td>
              <Recorded value={entry.details} />
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
