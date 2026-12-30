import { CircleCheckBig, LoaderCircle, OctagonX, TriangleAlert } from 'lucide-react';
import { Notice } from '@/components/common/Notice';
import { formatInstant, localDate, localTime } from '@/features/shows/format';
import { getErrorCode } from '@/lib/axios';
import { errorMessage } from '@/lib/formErrors';
import { cn } from '@/lib/utils';

// The server looked at the ticket and refused it.
const refusals = {
  TICKET_NOT_FOUND: 'Not a valid ticket.',
  VALIDATION_ERROR: 'Not a valid ticket.',
  TICKET_ALREADY_USED: 'Already used.',
  TICKET_CANCELLED: 'This booking was cancelled.',
  TICKET_SHOW_OVER: 'This show is over.',
  TICKET_OTHER_THEATRE: 'This ticket is for another theatre.',
};

// Anything else says nothing about the ticket.
const noAnswer =
  'No answer from the server. Scan the ticket again. If it is then already used, check the time: it may be this scan.';
const messages = {
  STAFF_THEATRE_MISSING: 'You are not assigned to a theatre yet. Ask an administrator.',
  RESOURCE_BUSY: 'The system is busy. Scan the ticket again.',
  NETWORK_ERROR: noAnswer,
  TIMEOUT: noAnswer,
};

/** Big enough to read at arm's length; icon and words tell the results apart without colour. */
function Result({ Icon, title, bandClass, className, children, ...props }) {
  return (
    <div className={cn('overflow-hidden rounded-lg border-4 bg-card', className)} {...props}>
      <p
        className={cn(
          'flex items-center gap-4 p-5 text-4xl leading-tight font-extrabold sm:text-6xl',
          bandClass,
        )}
      >
        <Icon aria-hidden="true" className="size-14 shrink-0 sm:size-20" strokeWidth={2.5} />
        <span>{title}</span>
      </p>
      {children && <div className="space-y-4 p-5 text-xl sm:text-2xl">{children}</div>}
    </div>
  );
}

export function Checking() {
  return <Result role="status" Icon={LoaderCircle} title="Checking…" className="border-input" />;
}

/** 'YYYY-MM-DD' of an instant on the theatre's clock. */
function dayAt(iso, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso));
}

/** @param {{ admission: object }} props The answer of POST /tickets/scan. */
export function Admitted({ admission }) {
  const { show, seats, reference, scannedAt } = admission;
  const isToday = show.localStart.startsWith(dayAt(scannedAt, show.timezone));
  return (
    <Result
      role="status"
      Icon={CircleCheckBig}
      title={`Admit ${seats.length}`}
      className="border-success"
      bandClass="bg-success text-primary-foreground"
    >
      {/* Staff check it: the server admits a ticket for a later day too. */}
      <div>
        <p className="text-4xl font-bold sm:text-5xl">{localTime(show.localStart)}</p>
        <p className="text-2xl font-bold sm:text-3xl">{localDate(show.localStart)}</p>
        {!isToday && (
          <Notice Icon={TriangleAlert} iconClass="size-6" className="mt-2 font-bold text-warning">
            Not today’s date. Check it.
          </Notice>
        )}
      </div>
      <p className="font-bold break-words">
        {seats.length === 1 ? 'Seat' : 'Seats'}{' '}
        {seats.map((seat) => `${seat.rowLabel}${seat.seatNumber}`).join(', ')}
      </p>
      <p className="break-words">
        {show.movie.title} · {show.screen.name}
      </p>
      <p className="font-mono text-base text-muted-foreground">{reference}</p>
    </Result>
  );
}

/** @param {{ error: unknown }} props The failed scan (Axios error). */
export function NotAdmitted({ error }) {
  const code = getErrorCode(error);
  const refusal = refusals[code];
  if (!refusal) {
    return (
      <Result role="alert" Icon={TriangleAlert} title="Could not check" className="border-warning">
        <p>{errorMessage(error, messages)}</p>
      </Result>
    );
  }
  const usedAt = code === 'TICKET_ALREADY_USED' && error.response.data.error.details?.scannedAt;
  return (
    <Result
      role="alert"
      Icon={OctagonX}
      title="Do not admit"
      className="border-destructive"
      bandClass="bg-destructive text-destructive-foreground"
    >
      <p className="font-bold">{refusal}</p>
      {usedAt && <p>Scanned on {formatInstant(usedAt)}.</p>}
    </Result>
  );
}
