import { seatCategoryName } from '@/lib/catalogue';
import { formatPaise, localDate, localTime } from '@/features/shows/format';

/** 'A1, A2 (Standard)', one line for each category. */
function SeatLines({ seats }) {
  const categories = [...new Set(seats.map((seat) => seat.category))];
  return categories.map((category) => (
    <span key={category} className="block">
      {seats
        .filter((seat) => seat.category === category)
        .map((seat) => `${seat.rowLabel}${seat.seatNumber}`)
        .join(', ')}{' '}
      ({seatCategoryName(category)})
    </span>
  ));
}

/**
 * What was, or is being, bought: show, seats and the price in parts (S8-09, UI-5-03). Used for a
 * booking and, before there is one, for the hold being paid.
 * @param {{ reference: string, show?: object, seats: object[], amounts: { subtotalPaise: number,
 *   feePaise: number, taxPaise: number, totalPaise: number } }} props show may still be loading.
 */
export function BookingSummary({ reference, show, seats, amounts }) {
  const facts = [
    ['Reference', <span className="font-mono">{reference}</span>],
    show && ['Movie', show.movie.title],
    show && [
      'Show',
      `${localDate(show.localStart)} · ${localTime(show.localStart)}–${localTime(show.localEnd)} (${show.timezone})`,
    ],
    show && ['Theatre', `${show.theatre.name} · ${show.screen.name} · ${show.theatre.address}`],
    seats.length > 0 && ['Seats', <SeatLines seats={seats} />],
  ].filter(Boolean);
  const prices = [
    [seats.length > 0 ? `Tickets (${seats.length})` : 'Tickets', amounts.subtotalPaise],
    ['Convenience fee', amounts.feePaise],
    amounts.taxPaise > 0 && ['Tax', amounts.taxPaise],
  ].filter(Boolean);
  return (
    <div className="max-w-xl space-y-4 text-sm">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <dl aria-label="Price" className="space-y-2 border-t pt-4 tabular-nums">
        {prices.map(([label, paise]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{formatPaise(paise)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t pt-2 font-semibold">
          <dt className="text-base">Total</dt>
          <dd className="text-lg">{formatPaise(amounts.totalPaise)}</dd>
        </div>
      </dl>
    </div>
  );
}
