import { useQuery } from '@tanstack/react-query';
import { TicketCheck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Notice } from '@/components/common/Notice';
import { LoadError, Loading } from '@/components/common/QueryState';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatInstant, localDate, localTime } from '@/features/shows/format';
import { getTicket } from '../api/bookingsApi';

/**
 * The ticket of a confirmed booking (S11-02, UI-5-02): the show, what staff ask for first (the
 * seats and the reference), and one QR code for all seats. The code holds only a token, nothing
 * about the customer; it is black on white with a white margin in every theme, or scanners fail.
 * The token is also shown as text, for a scanner that cannot read the screen.
 *
 * Only the code is waited for: the rest is in the booking, and the card keeps its size, so the
 * details below it do not jump (UI-9-04).
 */
export function Ticket({ booking }) {
  const query = useQuery({
    queryKey: ['bookings', booking.id, 'ticket'],
    queryFn: () => getTicket(booking.id),
    gcTime: 0, // it lets people in: not kept after leaving the page
  });
  if (query.data?.status === 'VOID') return null;
  const { show, seats, reference } = booking;
  return (
    <section
      aria-label="Ticket"
      className="w-full max-w-sm shrink-0 rounded-lg border bg-card break-words"
    >
      <div className="space-y-4 p-5">
        <div>
          <p className="text-lg font-semibold">{show.movie.title}</p>
          <p className="font-medium tabular-nums">
            {localDate(show.localStart)}, {localTime(show.localStart)}
          </p>
          <p className="text-sm text-muted-foreground">
            {show.theatre.name} · {show.screen.name}
          </p>
        </div>
        <dl className="flex justify-between gap-4">
          <div className="min-w-0">
            <dt className="text-xs font-medium text-muted-foreground">Seats</dt>
            <dd className="text-lg font-semibold tabular-nums">
              {seats.map((seat) => `${seat.rowLabel}${seat.seatNumber}`).join(', ')}
            </dd>
          </div>
          <div className="shrink-0 text-right">
            <dt className="text-xs font-medium text-muted-foreground">Reference</dt>
            <dd className="font-mono text-lg font-semibold">{reference}</dd>
          </div>
        </dl>
      </div>
      <div className="space-y-4 border-t border-dashed border-input p-5">
        {query.isPending && <Loading skeleton={<CodeSkeleton />}>Loading your ticket…</Loading>}
        {query.isError && <LoadError query={query} />}
        {query.data && (
          <TicketCode ticket={query.data} people={seats.length} timezone={show.timezone} />
        )}
      </div>
    </section>
  );
}

/** @param {{ ticket: object, people: number, timezone: string }} props */
function TicketCode({ ticket, people, timezone }) {
  const { status, token, scannedAt } = ticket;
  const used = status === 'USED';
  return (
    <>
      {used ? (
        <Notice Icon={TicketCheck} className="font-medium">
          Already used on {formatInstant(scannedAt, timezone)}. It cannot be used again.
        </Notice>
      ) : (
        <p className="text-sm">
          Show this code at the entrance. It lets in{' '}
          {people === 1 ? 'one person' : `${people} people`}, once.
        </p>
      )}
      <div className="relative mx-auto w-fit max-w-full">
        <QRCodeSVG
          value={token}
          size={224}
          marginSize={4}
          bgColor="#ffffff"
          fgColor="#000000"
          title="Ticket QR code"
          className={cn('h-auto max-w-full rounded-md', used && 'opacity-20')}
        />
        {used && (
          <span
            aria-hidden="true"
            className="absolute inset-0 m-auto h-fit w-fit -rotate-12 rounded-md border-2 border-foreground bg-card px-4 py-1 text-2xl font-bold"
          >
            USED
          </span>
        )}
      </div>
      {!used && (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer pointer-coarse:py-3">
            The code does not scan?
          </summary>
          <p className="font-mono text-xs break-all">{token}</p>
        </details>
      )}
    </>
  );
}

/** The space of TicketCode: two lines of text, the code and the line under it. */
function CodeSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10" />
      <Skeleton className="mx-auto aspect-square w-56 max-w-full" />
      <Skeleton className="h-5 w-44 pointer-coarse:h-11" />
    </div>
  );
}
