import { formatPaise } from '@/features/shows/format';
import { refundReasonText, refundStatusText } from '@/features/payments/messages';
import { useBookingRefund } from '../hooks/useBookingRefund';
import { RefundTimeline } from './RefundTimeline';

/** Why the money goes back, how far it is and how much. */
export function RefundInfo({ refund }) {
  return (
    <>
      <p>{refundReasonText[refund.reason] ?? refundReasonText.BOOKING_FAILED}</p>
      <p className="font-medium">
        {refundStatusText[refund.status] ?? refundStatusText.PENDING}{' '}
        {formatPaise(refund.amountPaise)}
      </p>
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
