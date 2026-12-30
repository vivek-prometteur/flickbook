import { PageTitle } from '@/components/common/PageTitle';
import { Ban, CircleX, Undo2 } from 'lucide-react';
import { BookingRefund, RefundAmount } from '@/features/bookings/components/BookingRefund';
import { FailedSeats, refundReasonText } from '../messages';

/** What happened, then what it means for the customer's money and seats (UI-3-05). */
function Outcome({ Icon, iconClass = 'text-muted-foreground', title, money, seats }) {
  return (
    <div className="max-w-xl space-y-4 rounded-lg border bg-card p-5">
      <PageTitle>{title}</PageTitle>
      <h1 className="type-page flex items-start gap-3">
        <Icon aria-hidden="true" className={`mt-1 size-6 shrink-0 md:size-7 ${iconClass}`} />
        {title}
      </h1>
      <dl className="space-y-4">
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Your money</dt>
          <dd className="space-y-1">{money}</dd>
        </div>
        {seats && (
          <div className="space-y-1">
            <dt className="text-sm text-muted-foreground">Your seats</dt>
            <dd>{seats}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/** @param {{ seats?: string }} props seats: one of FailedSeats; missing while it is not known. */
export function FailedOutcome({ seats }) {
  return (
    <Outcome
      Icon={CircleX}
      iconClass="text-destructive"
      title="The payment did not go through"
      // A failure report does not prove no charge happened (spec §9.1).
      money={
        seats === FailedSeats.BOOKED || seats === FailedSeats.LOST
          ? 'If money was taken anyway, it will be refunded.'
          : 'If money was taken anyway, it will be used for this booking or refunded.'
      }
      seats={seats}
    />
  );
}

/** Paid, but this payment booked nothing: the money goes back. */
export function RefundOutcome({ refund }) {
  const paidTwice = refund.reason === 'DUPLICATE_PAYMENT';
  const reason = refundReasonText[refund.reason] ?? refundReasonText.BOOKING_FAILED;
  return (
    <Outcome
      Icon={Undo2}
      title={paidTwice ? 'You paid twice for these seats' : 'Your seats could not be booked'}
      money={
        <>
          <RefundAmount refund={refund} />
          <p>
            {refund.status === 'SUCCEEDED'
              ? 'Your bank may take a few days to show it.'
              : 'You do not need to do anything.'}
          </p>
        </>
      }
      seats={paidTwice ? 'Booked, with your other payment.' : `Not booked. ${reason}`}
    />
  );
}

/** Booked, then cancelled by the customer, an admin or with the show. */
export function CancelledOutcome({ bookingId, refund }) {
  return (
    <Outcome
      Icon={Ban}
      title="Your booking is cancelled"
      money={<BookingRefund bookingId={bookingId} fallback={refund} />}
      seats="No longer yours. The ticket is not valid any more."
    />
  );
}
