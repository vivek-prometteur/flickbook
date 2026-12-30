import { BookingSummary } from './BookingSummary';
import { CancelBooking } from './CancelBooking';
import { Ticket } from './Ticket';

/** A booking as sold: its ticket first, then the price in parts and the way to cancel it. */
export function BookingDetails({ booking }) {
  const { reference, show, seats, ...amounts } = booking;
  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
      {booking.status === 'CONFIRMED' && <Ticket booking={booking} />}
      <div className="w-full max-w-xl min-w-0 space-y-6">
        <BookingSummary reference={reference} show={show} seats={seats} amounts={amounts} />
        <CancelBooking booking={booking} />
      </div>
    </div>
  );
}
