import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { getErrorCode } from '@/lib/axios';
import { errorMessage } from '@/lib/formErrors';
import { retryTransient } from '@/lib/retry';
import { formatPaise, formatInstant } from '@/features/shows/format';
import { cancelBooking } from '../api/bookingsApi';

const messages = {
  BOOKING_CANCELLATION_CLOSED: 'This booking can no longer be cancelled.',
  TICKET_ALREADY_USED: 'The ticket was already used, so this booking cannot be cancelled.',
  BOOKING_NOT_FOUND: 'This booking could not be found.',
  RESOURCE_BUSY: 'The system is busy. Please try again in a moment.',
};

/**
 * Cancels a whole booking after a second click (S9-02). Whether and until when it is possible is
 * the server's decision (`cancellableUntil`). Minimal UI until the full redesign.
 */
export function CancelBooking({ booking }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const cancel = useMutation({
    mutationFn: cancelBooking,
    retry: retryTransient,
    onSuccess: ({ booking: cancelled }) => {
      queryClient.setQueryData(['bookings', booking.id], cancelled);
      queryClient.invalidateQueries({ queryKey: ['shows', 'seats'] });
      // The lists, the ticket and the refund of this booking changed with it.
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      // The payment now carries the refund; the page shows it from there.
      return queryClient.invalidateQueries({ queryKey: ['payments'] });
    },
    onError: (error) => {
      if (getErrorCode(error) !== 'BOOKING_CANCELLATION_CLOSED') return;
      queryClient.invalidateQueries({ queryKey: ['bookings', booking.id] });
    },
  });

  const error = cancel.isError && (
    <p role="alert" className="text-sm text-destructive">
      {errorMessage(cancel.error, messages)}
    </p>
  );
  if (booking.status !== 'CONFIRMED') return null;
  if (!booking.cancellableUntil) {
    return error || <p className="text-sm">This booking can no longer be cancelled.</p>;
  }
  return (
    <div className="space-y-2">
      <p className="text-sm">
        You can cancel until {formatInstant(booking.cancellableUntil, booking.show.timezone)}.
      </p>
      {asking ? (
        <>
          <p className="text-sm">
            Cancel all {booking.seats.length} seat(s)? {formatPaise(booking.subtotalPaise)} will be
            refunded. The convenience fee ({formatPaise(booking.feePaise)}) is not refunded.
          </p>
          <div className="flex gap-2">
            <Button
              variant="destructive"
              disabled={cancel.isPending}
              // One key per attempt; React Query's own retries reuse it.
              onClick={() =>
                cancel.mutate({ bookingId: booking.id, idempotencyKey: crypto.randomUUID() })
              }
            >
              {cancel.isPending ? 'Cancelling…' : 'Yes, cancel booking'}
            </Button>
            <Button variant="outline" disabled={cancel.isPending} onClick={() => setAsking(false)}>
              Keep booking
            </Button>
          </div>
        </>
      ) : (
        <Button variant="outline" onClick={() => setAsking(true)}>
          Cancel booking
        </Button>
      )}
      {error}
    </div>
  );
}
