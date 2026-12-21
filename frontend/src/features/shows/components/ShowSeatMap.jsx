import { cn } from '@/lib/utils';
import { formatPaise } from '../format';

// Read-only for now (S4-10); seat selection comes with reservations (Sprint 5).
const STATUS = {
  AVAILABLE: { label: 'Available', classes: 'bg-white border-green-600' },
  RESERVED: { label: 'Held', classes: 'bg-amber-200 border-amber-400 text-amber-800' },
  BOOKED: { label: 'Booked', classes: 'bg-gray-400 border-gray-500 text-white' },
  DISABLED: { label: 'Not for sale', classes: 'border-transparent text-transparent' },
};

/**
 * One line per grid row, seats at their grid column, so aisles show as gaps. Row 1 is nearest
 * the screen. Prices per category are listed under the map.
 * @param {{ seats: Array<{ seatId: string, rowLabel: string, seatNumber: number,
 *   gridRow: number, gridCol: number, category: string, status: string,
 *   pricePaise: number | null }> }} props
 */
export function ShowSeatMap({ seats }) {
  if (seats.length === 0) return <p className="text-sm text-muted-foreground">No seats.</p>;

  const columns = Math.max(...seats.map((seat) => seat.gridCol));
  const rows = [...new Set(seats.map((seat) => seat.gridRow))].sort((a, b) => a - b);
  const prices = new Map();
  for (const seat of seats) {
    if (seat.pricePaise !== null) prices.set(seat.category, seat.pricePaise);
  }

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
                {rowSeats.map((seat) => (
                  <span
                    key={seat.seatId}
                    title={
                      seat.status === 'DISABLED'
                        ? undefined
                        : `${seat.rowLabel}${seat.seatNumber} · ${seat.category} · ${formatPaise(seat.pricePaise)} · ${STATUS[seat.status].label}`
                    }
                    className={cn(
                      'flex h-6 items-center justify-center rounded border text-[10px]',
                      STATUS[seat.status].classes,
                    )}
                    style={{ gridColumn: seat.gridCol }}
                  >
                    {seat.seatNumber}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <p className="flex flex-wrap gap-3 text-xs">
        {['AVAILABLE', 'RESERVED', 'BOOKED'].map((status) => (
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
