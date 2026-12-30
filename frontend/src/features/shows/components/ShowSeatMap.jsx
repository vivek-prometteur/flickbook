import { useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { formatPaise } from '../format';

// Text on every colour has a contrast of at least 4.5:1 (S11-08).
const STATUS = {
  AVAILABLE: { label: 'Available', classes: 'bg-white border-green-700 text-gray-900' },
  SELECTED: { label: 'Selected', classes: 'bg-green-700 border-green-800 text-white' },
  MINE: { label: 'Your hold', classes: 'bg-blue-700 border-blue-800 text-white' },
  RESERVED: { label: 'Held', classes: 'bg-amber-200 border-amber-600 text-amber-900' },
  BOOKED: { label: 'Booked', classes: 'bg-gray-600 border-gray-700 text-white line-through' },
};

const EMPTY = new Set();

/**
 * The seat an arrow key, Home or End leads to: left and right along the row, over aisles; up and
 * down to the nearest seat of the next row. The same seat at the edge; undefined for other keys.
 */
function seatInDirection(rows, seat, key) {
  const rowIndex = rows.findIndex((row) => row.includes(seat));
  const row = rows[rowIndex];
  const index = row.indexOf(seat);
  const nearest = (other) =>
    other?.reduce((best, candidate) =>
      Math.abs(candidate.gridCol - seat.gridCol) < Math.abs(best.gridCol - seat.gridCol)
        ? candidate
        : best,
    );
  switch (key) {
    case 'ArrowLeft':
      return row[index - 1] ?? seat;
    case 'ArrowRight':
      return row[index + 1] ?? seat;
    case 'ArrowUp':
      return nearest(rows[rowIndex - 1]) ?? seat;
    case 'ArrowDown':
      return nearest(rows[rowIndex + 1]) ?? seat;
    case 'Home':
      return row[0];
    case 'End':
      return row.at(-1);
    default:
      return undefined;
  }
}

/**
 * One line per grid row, seats at their grid column, so aisles show as gaps. Row 1 is nearest
 * the screen. Prices per category are listed under the map.
 * Selection (S6-07) is on only when `onToggleSeat` is given, and only for AVAILABLE seats.
 * `selectedSeatIds` is the local pick, `mySeatIds` the seats of the caller's server hold (the
 * map reports those as RESERVED like anyone else's). The seat map itself stays the only source
 * of availability.
 * Keyboard (S11-08): the map is one Tab stop; arrow keys, Home and End move between seats, Space
 * and Enter pick one. Seats that cannot be picked can still be reached, so that a screen reader
 * can tell which ones are taken.
 * @param {{ seats: Array<{ seatId: string, rowLabel: string, seatNumber: number,
 *   gridRow: number, gridCol: number, category: string, status: string,
 *   pricePaise: number | null }>, selectedSeatIds?: Set<string>, mySeatIds?: Set<string>,
 *   onToggleSeat?: (seatId: string) => void }} props
 */
export function ShowSeatMap({ seats, selectedSeatIds = EMPTY, mySeatIds = EMPTY, onToggleSeat }) {
  const map = useRef(null);
  const [currentSeatId, setCurrentSeatId] = useState(null);

  // DISABLED seats are never sold: they are only gaps in the drawing.
  const sold = seats.filter((seat) => seat.status !== 'DISABLED');
  if (sold.length === 0) return <p className="text-sm text-muted-foreground">No seats.</p>;

  const columns = Math.max(...seats.map((seat) => seat.gridCol));
  const rows = [...new Set(sold.map((seat) => seat.gridRow))]
    .sort((a, b) => a - b)
    .map((gridRow) =>
      sold.filter((seat) => seat.gridRow === gridRow).sort((a, b) => a.gridCol - b.gridCol),
    );
  const prices = new Map(sold.map((seat) => [seat.category, seat.pricePaise]));
  const tabStop =
    sold.find((seat) => seat.seatId === currentSeatId) ??
    sold.find((seat) => seat.status === 'AVAILABLE') ??
    sold[0];

  const shownStatus = (seat) => {
    if (seat.status === 'RESERVED' && mySeatIds.has(seat.seatId)) return 'MINE';
    if (seat.status === 'AVAILABLE' && selectedSeatIds.has(seat.seatId)) return 'SELECTED';
    return seat.status;
  };
  const legend = ['AVAILABLE', ...(onToggleSeat ? ['SELECTED'] : []), 'RESERVED', 'BOOKED'];
  if (mySeatIds.size > 0) legend.splice(1, 0, 'MINE');

  const onKeyDown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const seat = sold.find(({ seatId }) => seatId === event.target.dataset.seatId);
    const next = seat && seatInDirection(rows, seat, event.key);
    if (!next) return;
    event.preventDefault(); // no page scrolling
    map.current.querySelector(`[data-seat-id="${next.seatId}"]`).focus();
  };

  return (
    <div className="space-y-3">
      <p id="seat-map-help" className="text-sm text-muted-foreground">
        {onToggleSeat
          ? 'Tap a seat to pick it. With a keyboard: arrow keys to move, Space to pick.'
          : 'With a keyboard: arrow keys to move between seats.'}
      </p>
      {/* Padding keeps the focus ring of the outer seats inside the scrolling box. */}
      <div className="overflow-x-auto p-1">
        <div className="w-max min-w-full space-y-3">
          <div
            aria-hidden="true"
            className="mx-auto w-2/3 rounded bg-gray-300 py-1 text-center text-xs tracking-widest text-gray-900"
          >
            SCREEN
          </div>
          <div
            ref={map}
            role="group"
            aria-label="Seat map, front row first"
            aria-describedby="seat-map-help"
            onKeyDown={onKeyDown}
            className="mx-auto w-fit space-y-1"
          >
            {rows.map((row) => (
              <div
                key={row[0].gridRow}
                role="group"
                aria-label={`Row ${row[0].rowLabel}`}
                className="flex items-center gap-2"
              >
                <span aria-hidden="true" className="w-6 text-right text-xs font-semibold">
                  {row[0].rowLabel}
                </span>
                <div
                  className="grid gap-1"
                  style={{ gridTemplateColumns: `repeat(${columns}, 1.75rem)` }}
                >
                  {row.map((seat) => {
                    const status = shownStatus(seat);
                    const pickable = Boolean(onToggleSeat) && seat.status === 'AVAILABLE';
                    const name = `${seat.rowLabel}${seat.seatNumber} · ${seat.category} · ${formatPaise(seat.pricePaise)} · ${STATUS[status].label}`;
                    return (
                      <button
                        key={seat.seatId}
                        type="button"
                        data-seat-id={seat.seatId}
                        title={name}
                        aria-label={name}
                        aria-pressed={pickable ? status === 'SELECTED' : undefined}
                        aria-disabled={pickable ? undefined : true}
                        tabIndex={seat === tabStop ? 0 : -1}
                        onFocus={() => setCurrentSeatId(seat.seatId)}
                        onClick={pickable ? () => onToggleSeat(seat.seatId) : undefined}
                        className={cn(
                          'flex h-7 items-center justify-center rounded border text-[11px]',
                          'outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                          STATUS[status].classes,
                          pickable ? 'cursor-pointer hover:opacity-80' : 'cursor-default',
                        )}
                        style={{ gridColumn: seat.gridCol }}
                      >
                        {seat.seatNumber}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <ul aria-label="Colours" className="flex flex-wrap gap-3 text-xs">
        {legend.map((status) => (
          <li key={status} className="flex items-center gap-1">
            <span className={cn('inline-block size-3 rounded border', STATUS[status].classes)} />{' '}
            {STATUS[status].label}
          </li>
        ))}
      </ul>
      <ul aria-label="Prices" className="flex flex-wrap gap-3 text-sm">
        {[...prices].map(([category, paise]) => (
          <li key={category}>
            {category} {formatPaise(paise)}
          </li>
        ))}
      </ul>
    </div>
  );
}
