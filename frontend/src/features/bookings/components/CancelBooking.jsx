import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { getErrorCode } from '@/lib/axios';
import { errorMessage } from '@/lib/formErrors';
import { retryTransient } from '@/lib/retry';
import { formatPaise, formatInstant } from '@/features/shows/format';
import { focusMain } from '@/lib/usePageChange';
import { newUuid } from '@/lib/uuid';
import { cancelBooking } from '../api/bookingsApi';

const messages = {
  BOOKING_CANCELLATION_CLOSED: 'This booking can no longer be cancelled.',
  TICKET_ALREADY_USED: 'The ticket was already used, so this booking cannot be cancelled.',
  BOOKING_NOT_FOUND: 'This booking could not be found.',
  RESOURCE_BUSY: 'The system is busy. Please try again in a moment.',
};

/**
 * Cancels a whole booking after asking in a dialog, which shows what is refunded and what is not
 * (S9-02, UI-5-04). Whether and until when it is possible is the server's decision
 * (`cancellableUntil`).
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

  // The button that had the focus goes away; what happened is told at the top of the page.
  const lastStatus = useRef(booking.status);
  useEffect(() => {
    if (lastStatus.current === booking.status) return;
    lastStatus.current = booking.status;
    window.scrollTo(0, 0);
    focusMain();
  }, [booking.status]);

  const error = cancel.isError ? errorMessage(cancel.error, messages) : null;
  if (booking.status !== 'CONFIRMED') return null;
  if (!booking.cancellableUntil) {
    return (
      <p role={error ? 'alert' : undefined} className="text-sm text-muted-foreground">
        {error ?? messages.BOOKING_CANCELLATION_CLOSED}
      </p>
    );
  }
  const seats = booking.seats.length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        You can cancel until {formatInstant(booking.cancellableUntil, booking.show.timezone)}.
      </p>
      <ConfirmDialog
        open={asking}
        onOpenChange={(open) => {
          if (open) cancel.reset(); // an error of the last try is not about this one
          setAsking(open);
        }}
        trigger={<Button variant="outline">Cancel booking</Button>}
        title="Cancel this booking?"
        confirmLabel="Yes, cancel booking"
        pendingLabel="Cancelling…"
        cancelLabel="Keep booking"
        pending={cancel.isPending}
        error={error}
        // One key per attempt; React Query's own retries reuse it.
        onConfirm={() => cancel.mutate({ bookingId: booking.id, idempotencyKey: newUuid() })}
      >
        <p>
          {seats === 1 ? 'Your seat goes' : `All ${seats} seats go`} back on sale and the ticket
          stops working. This cannot be undone.
        </p>
        <dl className="space-y-1 tabular-nums">
          <div className="flex justify-between gap-4 text-base font-semibold text-foreground">
            <dt>You get back</dt>
            <dd>{formatPaise(booking.subtotalPaise)}</dd>
          </div>
          {booking.feePaise > 0 && (
            <div className="flex justify-between gap-4">
              <dt>Convenience fee, not refunded</dt>
              <dd>{formatPaise(booking.feePaise)}</dd>
            </div>
          )}
        </dl>
      </ConfirmDialog>
    </div>
  );
}
