import { useLayoutEffect, useRef, useState } from 'react';
import { Check, Lock, X } from 'lucide-react';
import { SEAT_CATEGORIES, seatCategoryName } from '@/lib/catalogue';
import { cn } from '@/lib/utils';
import { formatPaise } from '../format';

// Design system A4. Each state has its own shape as well as its colour, so that all five can be told
// apart without colour: an icon takes the place of the number, or stripes lie behind it.
const STATUS = {
  AVAILABLE: { label: 'Available', classes: 'border-input bg-card text-foreground' },
  SELECTED: {
    label: 'Selected',
    classes: 'border-primary bg-primary text-primary-foreground',
    Icon: Check,
  },
  MINE: {
    label: 'Your hold',
    classes: 'border-seat-mine bg-seat-mine text-seat-mine-foreground',
    Icon: Lock,
  },
  RESERVED: {
    label: 'Held',
    classes: 'seat-stripes border-transparent bg-seat-held text-seat-held-foreground',
  },
  BOOKED: {
    label: 'Booked',
    classes: 'border-border bg-seat-booked text-seat-booked-foreground',
    Icon: X,
  },
};

// Lines along the bottom edge of a seat (A4). None for STANDARD.
const CATEGORY_LINES = { PREMIUM: 1, RECLINER: 2 };

/** The mark of a seat's category, in the text colour of its state. Its parent is `relative`. */
function CategoryMark({ category }) {
  const lines = CATEGORY_LINES[category];
  if (!lines) return null;
  return (
    <span aria-hidden="true" className="absolute inset-x-1.5 bottom-[3px] space-y-[2px]">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="block h-[2px] rounded-full bg-current" />
      ))}
    </span>
  );
}

/** What a seat shows: the icon of its state, else its number. */
function SeatFace({ status, children }) {
  const { Icon } = STATUS[status];
  return Icon ? (
    <Icon aria-hidden="true" className="size-4 pointer-coarse:size-5" strokeWidth={2.5} />
  ) : (
    children
  );
}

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
 * the screen. Prices per category are listed above the map, each with the mark its seats carry.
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
  const box = useRef(null);
  const map = useRef(null);
  const [currentSeatId, setCurrentSeatId] = useState(null);

  // A hall wider than the page opens on its middle, where the screen is.
  useLayoutEffect(() => {
    const { current } = box;
    if (current) current.scrollLeft = (current.scrollWidth - current.clientWidth) / 2;
  }, []);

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
  const categories = SEAT_CATEGORIES.filter((category) => prices.has(category));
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
    const button = map.current.querySelector(`[data-seat-id="${next.seatId}"]`);
    // focus() alone may leave the seat half behind the row letters or the booking bar: it ignores
    // scroll padding and margin.
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <div className="space-y-3">
      <p id="seat-map-help" className="text-sm text-muted-foreground">
        {onToggleSeat && 'Tap a seat to pick it. '}
        <span className="pointer-coarse:hidden">
          With a keyboard: arrow keys to move{onToggleSeat ? ', Space to pick' : ' between seats'}.
        </span>
      </p>
      <ul aria-label="Prices" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {categories.map((category) => (
          <li key={category} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={cn('relative size-7 rounded-md border', STATUS.AVAILABLE.classes)}
            >
              <CategoryMark category={category} />
            </span>
            {seatCategoryName(category)}{' '}
            <span className="font-semibold tabular-nums">{formatPaise(prices.get(category))}</span>
          </li>
        ))}
      </ul>
      {/* Only this box scrolls sideways, up to the page edges on a phone. Its padding keeps the focus
          outline of the outer seats visible; the scroll padding keeps a focused seat clear of the
          row letters. */}
      <div
        ref={box}
        className="-mx-4 overflow-x-auto overscroll-x-contain scroll-px-10 px-4 py-1 [--seat:2rem] md:mx-0 md:px-1 pointer-coarse:[--seat:2.75rem]"
      >
        <div className="mx-auto w-fit space-y-4">
          <div aria-hidden="true" className="ml-8 text-center">
            <div className="h-5 rounded-t-[50%] border-t-4 border-input" />
            <p className="-mt-1 text-xs text-muted-foreground">Screen this way</p>
          </div>
          <div
            ref={map}
            role="group"
            aria-label="Seat map, front row first"
            aria-describedby="seat-map-help"
            onKeyDown={onKeyDown}
            className="space-y-1"
          >
            {rows.map((row) => (
              <div
                key={row[0].gridRow}
                role="group"
                aria-label={`Row ${row[0].rowLabel}`}
                className="flex gap-1"
              >
                <span
                  aria-hidden="true"
                  className="sticky -left-4 z-10 flex w-7 shrink-0 items-center justify-center bg-background text-sm font-semibold md:-left-1"
                >
                  {row[0].rowLabel}
                </span>
                <div
                  className="grid gap-1"
                  style={{ gridTemplateColumns: `repeat(${columns}, var(--seat))` }}
                >
                  {row.map((seat) => {
                    const status = shownStatus(seat);
                    const pickable = Boolean(onToggleSeat) && seat.status === 'AVAILABLE';
                    const name = `${seat.rowLabel}${seat.seatNumber} · ${seatCategoryName(seat.category)} · ${formatPaise(seat.pricePaise)} · ${STATUS[status].label}`;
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
                          'relative flex h-(--seat) scroll-mb-48 items-center justify-center rounded-md border text-xs tabular-nums pointer-coarse:text-sm',
                          CATEGORY_LINES[seat.category] && 'pb-1.5',
                          STATUS[status].classes,
                          pickable ? 'cursor-pointer hover:border-primary' : 'cursor-default',
                        )}
                        style={{ gridColumn: seat.gridCol }}
                      >
                        <SeatFace status={status}>{seat.seatNumber}</SeatFace>
                        <CategoryMark category={seat.category} />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {legend.map((status) => (
          <li key={status} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={cn(
                'flex size-7 items-center justify-center rounded-md border',
                STATUS[status].classes,
              )}
            >
              <SeatFace status={status} />
            </span>
            {STATUS[status].label}
          </li>
        ))}
      </ul>
    </div>
  );
}
