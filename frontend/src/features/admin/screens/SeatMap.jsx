import { cn } from '@/lib/utils';

const CATEGORY_CLASSES = {
  STANDARD: 'bg-sky-200 border-sky-400',
  PREMIUM: 'bg-amber-200 border-amber-400',
  RECLINER: 'bg-violet-300 border-violet-500',
};
const DISABLED_CLASSES = 'bg-gray-100 border-gray-300 text-gray-400 line-through';

/**
 * Read-only drawing of a layout: one line per grid row, seats placed at their grid column, so
 * aisles show as gaps. Row 1 is nearest the screen.
 * @param {{ seats: Array<{ rowLabel: string, seatNumber: number, gridRow: number,
 *   gridCol: number, category: string, isDisabled: boolean }> }} props
 */
export function SeatMap({ seats }) {
  if (seats.length === 0) return <p className="text-sm text-muted-foreground">No seats yet.</p>;

  const columns = Math.max(...seats.map((seat) => seat.gridCol));
  const rows = [...new Set(seats.map((seat) => seat.gridRow))].sort((a, b) => a - b);
  const sellable = seats.filter((seat) => !seat.isDisabled).length;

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
                    key={seat.seatNumber}
                    title={`${seat.rowLabel}${seat.seatNumber} · ${seat.category}${seat.isDisabled ? ' · disabled' : ''}`}
                    className={cn(
                      'flex h-6 items-center justify-center rounded border text-[10px]',
                      seat.isDisabled ? DISABLED_CLASSES : CATEGORY_CLASSES[seat.category],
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
        {Object.entries(CATEGORY_CLASSES).map(([category, classes]) => (
          <span key={category} className="flex items-center gap-1">
            <span className={cn('inline-block size-3 rounded border', classes)} /> {category}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className={cn('inline-block size-3 rounded border', DISABLED_CLASSES)} /> Disabled
        </span>
        <span className="font-medium">
          {seats.length} seats, {sellable} sellable
        </span>
      </p>
    </div>
  );
}
