import { cn } from '@/lib/utils';
import { formatPaise } from '../format';

const STATUS = {
  AVAILABLE: { label: 'Available', classes: 'bg-white border-green-600' },
  SELECTED: { label: 'Selected', classes: 'bg-green-600 border-green-700 text-white' },
  MINE: { label: 'Your hold', classes: 'bg-blue-600 border-blue-700 text-white' },
  RESERVED: { label: 'Held', classes: 'bg-amber-200 border-amber-400 text-amber-800' },
  BOOKED: { label: 'Booked', classes: 'bg-gray-400 border-gray-500 text-white' },
  DISABLED: { label: 'Not for sale', classes: 'border-transparent text-transparent' },
};

const EMPTY = new Set();

/**
 * One line per grid row, seats at their grid column, so aisles show as gaps. Row 1 is nearest
 * the screen. Prices per category are listed under the map.
 * Selection (S6-07) is on only when `onToggleSeat` is given: then AVAILABLE seats are buttons.
 * `selectedSeatIds` is the local pick, `mySeatIds` the seats of the caller's server hold (the
 * map reports those as RESERVED like anyone else's). The seat map itself stays the only source
 * of availability.
 * @param {{ seats: Array<{ seatId: string, rowLabel: string, seatNumber: number,
 *   gridRow: number, gridCol: number, category: string, status: string,
 *   pricePaise: number | null }>, selectedSeatIds?: Set<string>, mySeatIds?: Set<string>,
 *   onToggleSeat?: (seatId: string) => void }} props
 */
export function ShowSeatMap({ seats, selectedSeatIds = EMPTY, mySeatIds = EMPTY, onToggleSeat }) {
  if (seats.length === 0) return <p className="text-sm text-muted-foreground">No seats.</p>;

  const columns = Math.max(...seats.map((seat) => seat.gridCol));
  const rows = [...new Set(seats.map((seat) => seat.gridRow))].sort((a, b) => a - b);
  const prices = new Map();
  for (const seat of seats) {
    if (seat.pricePaise !== null) prices.set(seat.category, seat.pricePaise);
  }

  const shownStatus = (seat) => {
    if (seat.status === 'RESERVED' && mySeatIds.has(seat.seatId)) return 'MINE';
    if (seat.status === 'AVAILABLE' && selectedSeatIds.has(seat.seatId)) return 'SELECTED';
    return seat.status;
  };
  const legend = ['AVAILABLE', ...(onToggleSeat ? ['SELECTED'] : []), 'RESERVED', 'BOOKED'];
  if (mySeatIds.size > 0) legend.splice(1, 0, 'MINE');

  return (
    <div className="space-y-3 overflow-x-auto">
      <div className="mx-auto w-2/3 rounded bg-gray-300 py-1 text-center text-xs tracking-widest">
        SCREEN
      </div>
      <div className="space-y-1">
        {rows.map((gridRow) => {
          const rowSeats = seats.filter((seat) => seat.gridRow === gridRow);
          return (
            <div key={gridRow} className="flex items-center gap-2">
              <span className="w-6 text-right text-xs font-semibold">{rowSeats[0].rowLabel}</span>
              <div
                className="grid gap-1"
                style={{ gridTemplateColumns: `repeat(${columns}, 1.6rem)` }}
              >
                {rowSeats.map((seat) => {
                  const status = shownStatus(seat);
                  const name = `${seat.rowLabel}${seat.seatNumber}`;
                  const title =
                    status === 'DISABLED'
                      ? undefined
                      : `${name} · ${seat.category} · ${formatPaise(seat.pricePaise)} · ${STATUS[status].label}`;
                  const classes = cn(
                    'flex h-6 items-center justify-center rounded border text-[10px]',
                    STATUS[status].classes,
                  );
                  const style = { gridColumn: seat.gridCol };
                  if (onToggleSeat && seat.status === 'AVAILABLE') {
                    return (
                      <button
                        key={seat.seatId}
                        type="button"
                        title={title}
                        aria-label={title}
                        aria-pressed={status === 'SELECTED'}
                        onClick={() => onToggleSeat(seat.seatId)}
                        className={cn(classes, 'cursor-pointer hover:opacity-80')}
                        style={style}
                      >
                        {seat.seatNumber}
                      </button>
                    );
                  }
                  return (
                    <span key={seat.seatId} title={title} className={classes} style={style}>
                      {seat.seatNumber}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <p className="flex flex-wrap gap-3 text-xs">
        {legend.map((status) => (
          <span key={status} className="flex items-center gap-1">
            <span className={cn('inline-block size-3 rounded border', STATUS[status].classes)} />{' '}
            {STATUS[status].label}
          </span>
        ))}
      </p>
      <p className="flex flex-wrap gap-3 text-sm">
        {[...prices].map(([category, paise]) => (
          <span key={category}>
            {category} {formatPaise(paise)}
          </span>
        ))}
      </p>
    </div>
  );
}
