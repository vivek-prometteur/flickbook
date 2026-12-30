import { StatusBadge } from '@/components/common/StatusBadge';
import { formatInstant, formatPaise } from '@/features/shows/format';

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

/** "SUCCEEDED ₹472.00 (BOOKING_CANCELLED)", or a dash without a refund. */
export function RefundCell({ refund }) {
  if (!refund) return '–';
  return (
    <>
      <RawStatus>{refund.status}</RawStatus> {formatPaise(refund.amountPaise)} ({refund.reason})
    </>
  );
}

/**
 * A table that scrolls sideways on its own on a small screen.
 * @param {{ label: string, columns: string[], children: import('react').ReactNode }} props
 */
export function Table({ label, columns, children }) {
  return (
    // Focusable, so that the keyboard can scroll it.
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="overflow-x-auto rounded border outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted">
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col" className="p-2 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y align-top [&_td]:p-2">{children}</tbody>
      </table>
    </div>
  );
}

/** Label and value pairs. @param {{ rows: Array<[string, import('react').ReactNode] | false> }} p */
export function Facts({ rows }) {
  return (
    <dl className="grid max-w-3xl grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.filter(Boolean).map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Everything recorded about a payment and its refund, oldest first. */
export function PaymentHistory({ history }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xl font-semibold">History</h2>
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
            <td className="font-mono text-xs">{entry.details && JSON.stringify(entry.details)}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
