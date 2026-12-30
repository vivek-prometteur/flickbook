import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatInstant, localDate, localTime } from '@/features/shows/format';
import { getErrorCode } from '@/lib/axios';
import { errorMessage } from '@/lib/formErrors';
import { scanTicket } from '../api/ticketsApi';

const messages = {
  TICKET_NOT_FOUND: 'Not a valid ticket.',
  TICKET_ALREADY_USED: 'Already used.',
  TICKET_CANCELLED: 'This booking was cancelled.',
  TICKET_SHOW_OVER: 'This show is over.',
  TICKET_OTHER_THEATRE: 'This ticket is for another theatre.',
  STAFF_THEATRE_MISSING: 'You are not assigned to a theatre yet. Ask an administrator.',
  RESOURCE_BUSY: 'The system is busy. Please scan again.',
};

/**
 * For theatre staff at the door (S11-03). A handheld scanner types the code and presses Enter, so
 * the field takes the focus back after every scan. Minimal UI until the full redesign.
 */
export function ScanPage() {
  const input = useRef(null);
  const scan = useMutation({
    mutationFn: scanTicket,
    retry: false,
    onSettled: () => input.current?.focus(),
  });

  const onSubmit = (event) => {
    event.preventDefault();
    const token = input.current.value.trim();
    if (!token || scan.isPending) return;
    scan.mutate(token);
    input.current.value = '';
  };

  const usedAt =
    getErrorCode(scan.error) === 'TICKET_ALREADY_USED' &&
    scan.error.response.data.error.details?.scannedAt;
  return (
    <section className="max-w-xl space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Scan tickets</h1>
      <form onSubmit={onSubmit} className="space-y-2">
        <Label htmlFor="ticket-code">Ticket code</Label>
        <div className="flex gap-2">
          <Input id="ticket-code" ref={input} autoFocus autoComplete="off" spellCheck={false} />
          <Button type="submit" disabled={scan.isPending}>
            {scan.isPending ? 'Checking…' : 'Check'}
          </Button>
        </div>
      </form>
      {scan.isError && (
        <div role="alert" className="rounded border-2 border-red-700 bg-red-50 p-4 text-red-900">
          <p className="text-xl font-bold">Do not admit</p>
          <p>{errorMessage(scan.error, messages)}</p>
          {usedAt && <p>Scanned on {formatInstant(usedAt)}.</p>}
        </div>
      )}
      {scan.isSuccess && (
        <div
          role="status"
          className="rounded border-2 border-green-700 bg-green-50 p-4 text-green-900"
        >
          <p className="text-xl font-bold">Admit {scan.data.seats.length}</p>
          <p className="font-medium">
            {scan.data.seats.map((seat) => `${seat.rowLabel}${seat.seatNumber}`).join(', ')}
          </p>
          <p>
            {scan.data.show.movie.title} · {scan.data.show.screen.name}
          </p>
          {/* Check it: a ticket for another day is accepted too. */}
          <p className="font-medium">
            {localDate(scan.data.show.localStart)}, {localTime(scan.data.show.localStart)}
          </p>
          <p className="font-mono text-sm">{scan.data.reference}</p>
        </div>
      )}
    </section>
  );
}
