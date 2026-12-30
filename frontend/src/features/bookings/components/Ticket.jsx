import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { LoadError, Loading } from '@/components/common/QueryState';
import { cn } from '@/lib/utils';
import { formatInstant } from '@/features/shows/format';
import { getTicket } from '../api/bookingsApi';

/**
 * The ticket of a confirmed booking (S11-02): one QR code for all its seats, under what staff ask
 * for first, the seats and the reference (UI-3-04). The code holds only
 * a token, nothing about the customer. The token is also shown as text, for a scanner that
 * cannot read the screen.
 */
export function Ticket({ booking }) {
  const query = useQuery({
    queryKey: ['bookings', booking.id, 'ticket'],
    queryFn: () => getTicket(booking.id),
    gcTime: 0, // it lets people in: not kept after leaving the page
  });
  if (query.isPending) return <Loading>Loading your ticket…</Loading>;
  if (query.isError) return <LoadError query={query} />;

  const { status, token, scannedAt } = query.data;
  if (status === 'VOID') return null;
  return (
    <section
      aria-label="Ticket"
      className="w-full max-w-sm space-y-4 rounded-lg border bg-card p-5"
    >
      <dl className="flex justify-between gap-4">
        <div className="min-w-0">
          <dt className="text-xs font-medium text-muted-foreground">Seats</dt>
          <dd className="text-lg font-semibold tabular-nums">
            {booking.seats.map((seat) => `${seat.rowLabel}${seat.seatNumber}`).join(', ')}
          </dd>
        </div>
        <div className="shrink-0 text-right">
          <dt className="text-xs font-medium text-muted-foreground">Reference</dt>
          <dd className="font-mono text-lg font-semibold">{booking.reference}</dd>
        </div>
      </dl>
      {status === 'USED' ? (
        <p className="text-sm">
          This ticket was used on {formatInstant(scannedAt, booking.show.timezone)}. It cannot be
          used again.
        </p>
      ) : (
        <p className="text-sm">
          Show this code at the entrance. It lets in{' '}
          {booking.seats.length === 1 ? 'one person' : `${booking.seats.length} people`}, once.
        </p>
      )}
      <QRCodeSVG
        value={token}
        size={224}
        marginSize={4}
        title="Ticket QR code"
        className={cn('mx-auto max-w-full rounded-md', status === 'USED' && 'opacity-30')}
      />
      <details className="text-sm">
        <summary>The code does not scan?</summary>
        <p className="font-mono text-xs break-all">{token}</p>
      </details>
    </section>
  );
}
