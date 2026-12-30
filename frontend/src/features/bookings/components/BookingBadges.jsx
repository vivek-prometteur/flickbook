import { StatusBadge } from '@/components/common/StatusBadge';
import { formatPaise } from '@/features/shows/format';

const refundBadge = {
  PENDING: ['waiting', 'Refund started'],
  PROCESSING: ['waiting', 'Refund started'],
  SUCCEEDED: ['good', 'Refunded'],
  FAILED: ['waiting', 'Refund delayed'],
  REQUIRES_RECONCILIATION: ['waiting', 'Refund delayed'],
};

/**
 * Booking, payment and refund state at a glance (S11-04).
 * @param {{ booking: { status: string }, refund?: { status: string, amountPaise: number } | null }}
 *   props A booking exists only because its payment succeeded, so it is always paid.
 */
export function BookingBadges({ booking, refund }) {
  const [tone, text] = refundBadge[refund?.status] ?? [];
  return (
    <span className="flex flex-wrap gap-2">
      {booking.status === 'CONFIRMED' ? (
        <StatusBadge tone="good">Confirmed</StatusBadge>
      ) : (
        <StatusBadge tone="bad">Cancelled</StatusBadge>
      )}
      <StatusBadge>Paid</StatusBadge>
      {refund && (
        <StatusBadge tone={tone}>
          {text} · {formatPaise(refund.amountPaise)}
        </StatusBadge>
      )}
    </span>
  );
}
