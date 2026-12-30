import { formatPaise } from '@/features/shows/format';
import { refundReasonText, refundStatusText } from '@/features/payments/messages';
import { useBookingRefund } from '../hooks/useBookingRefund';
import { RefundTimeline } from './RefundTimeline';

/** How far a refund is and how much. */
export function RefundAmount({ refund }) {
  return (
    <p className="font-medium">
      {refundStatusText[refund.status] ?? refundStatusText.PENDING}{' '}
      {formatPaise(refund.amountPaise)}
    </p>
  );
}

/** Why the money goes back, how far it is and how much. */
function RefundInfo({ refund }) {
  return (
    <>
      <p>{refundReasonText[refund.reason] ?? refundReasonText.BOOKING_FAILED}</p>
      <RefundAmount refund={refund} />
    </>
  );
}

/**
 * A cancelled booking's refund with its timeline (S9-06).
 * @param {{ bookingId: string, fallback?: object }} props fallback: a copy of the refund to show
 *   until the timeline is loaded, and when it cannot be
 */
export function BookingRefund({ bookingId, fallback }) {
  const loaded = useBookingRefund(bookingId);
  const refund = loaded ?? fallback;
  if (!refund) return null;
  return (
    <>
      <RefundInfo refund={refund} />
      {loaded && <RefundTimeline timeline={loaded.timeline} />}
    </>
  );
}
