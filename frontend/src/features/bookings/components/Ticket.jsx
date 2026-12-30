import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { LoadError, Loading } from '@/components/common/QueryState';
import { formatInstant } from '@/features/shows/format';
import { getTicket } from '../api/bookingsApi';

/**
 * The ticket of a confirmed booking (S11-02): one QR code for all its seats. The code holds only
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
    <section aria-label="Ticket" className="w-fit max-w-full space-y-2 rounded border p-4">
      {status === 'USED' ? (
        <p>
          This ticket was used on {formatInstant(scannedAt, booking.show.timezone)}. It cannot be
          used again.
        </p>
      ) : (
        <p>Show this code at the entrance. It admits all {booking.seats.length} seat(s), once.</p>
      )}
      <QRCodeSVG
        value={token}
        size={224}
        marginSize={4}
        title="Ticket QR code"
        className={status === 'USED' ? 'opacity-30' : undefined}
      />
      <details className="text-sm">
        <summary>The code does not scan?</summary>
        <p className="font-mono text-xs break-all">{token}</p>
      </details>
    </section>
  );
}
