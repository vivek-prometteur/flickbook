import { seatCategoryName } from '@/lib/catalogue';
import { formatPaise, localDate, localTime } from '@/features/shows/format';

/**
 * What was, or is being, bought: show, seats and amounts (S8-09). Used for a booking and, before
 * there is one, for the hold being paid. Minimal UI until the full redesign.
 * @param {{ reference: string, show?: object, seats: object[], amounts: { subtotalPaise: number,
 *   feePaise: number, taxPaise: number, totalPaise: number } }} props show may still be loading.
 */
export function BookingSummary({ reference, show, seats, amounts }) {
  const rows = [
    ['Reference', <span className="font-mono">{reference}</span>],
    show && ['Movie', show.movie.title],
    show && [
      'Show',
      `${localDate(show.localStart)} · ${localTime(show.localStart)}–${localTime(show.localEnd)} (${show.timezone})`,
    ],
    show && ['Theatre', `${show.theatre.name} · ${show.screen.name} · ${show.theatre.address}`],
    seats.length > 0 && [
      'Seats',
      seats
        .map((seat) => `${seat.rowLabel}${seat.seatNumber} (${seatCategoryName(seat.category)})`)
        .join(', '),
    ],
    ['Tickets', formatPaise(amounts.subtotalPaise)],
    ['Convenience fee', formatPaise(amounts.feePaise)],
    amounts.taxPaise > 0 && ['Tax', formatPaise(amounts.taxPaise)],
    ['Total', <strong>{formatPaise(amounts.totalPaise)}</strong>],
  ].filter(Boolean);
  return (
    <dl className="grid max-w-xl grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
