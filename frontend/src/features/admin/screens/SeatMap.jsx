import { SeatCategoryMark } from '@/components/common/SeatCategoryMark';
import { SEAT_CATEGORIES, seatCategoryName } from '@/lib/catalogue';
import { cn } from '@/lib/utils';

const SOLD = 'border-input bg-card';
const DISABLED = 'border-dashed border-input text-muted-foreground line-through';

/**
 * Read-only drawing of a layout: one line per grid row, seats placed at their grid column, so
 * aisles show as gaps. Row 1 is nearest the screen. Categories carry the marks customers see.
 * @param {{ seats: Array<{ rowLabel: string, seatNumber: number, gridRow: number,
 *   gridCol: number, category: string, isDisabled: boolean }> }} props
 */
export function SeatMap({ seats }) {
  if (seats.length === 0) return <p className="text-sm text-muted-foreground">No seats yet.</p>;

  const columns = Math.max(...seats.map((seat) => seat.gridCol));
  const rows = [...new Set(seats.map((seat) => seat.gridRow))].sort((a, b) => a - b);
  const sold = seats.filter((seat) => !seat.isDisabled);

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      {/* Focusable, so that the keyboard can scroll it. */}
      <div
        role="region"
        aria-label="Seat map"
        tabIndex={0}
        className="relative overflow-x-auto pb-1"
      >
        <div
          role="img"
          aria-label={`${rows.length} rows, ${seats.length} seats, ${sold.length} for sale`}
          className="mx-auto w-fit space-y-1"
        >
          <div className="ml-8 pb-3 text-center">
            <div className="h-5 rounded-t-[50%] border-t-4 border-input" />
            <p className="-mt-1 text-xs text-muted-foreground">Screen</p>
          </div>
          {rows.map((gridRow) => {
            const rowSeats = seats.filter((seat) => seat.gridRow === gridRow);
            return (
              <div key={gridRow} className="flex gap-1">
                <span className="sticky left-0 z-10 flex w-7 shrink-0 items-center justify-center bg-card text-sm font-semibold">
                  {rowSeats[0].rowLabel}
                </span>
                <div
                  className="grid gap-1"
                  style={{ gridTemplateColumns: `repeat(${columns}, 2rem)` }}
                >
                  {rowSeats.map((seat) => (
                    <span
                      key={seat.seatNumber}
                      title={`${seat.rowLabel}${seat.seatNumber} · ${seatCategoryName(seat.category)}${seat.isDisabled ? ' · disabled' : ''}`}
                      className={cn(
                        'relative flex h-8 items-center justify-center rounded-md border text-xs tabular-nums',
                        seat.category !== 'STANDARD' && 'pb-1.5',
                        seat.isDisabled ? DISABLED : SOLD,
                      )}
                      style={{ gridColumn: seat.gridCol }}
                    >
                      {seat.seatNumber}
                      <SeatCategoryMark category={seat.category} />
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <ul aria-label="Legend" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        {SEAT_CATEGORIES.map((category) => (
          <li key={category} className="flex items-center gap-2">
            <span aria-hidden="true" className={cn('relative size-7 rounded-md border', SOLD)}>
              <SeatCategoryMark category={category} />
            </span>
            {seatCategoryName(category)}
            <span className="tabular-nums text-muted-foreground">
              {sold.filter((seat) => seat.category === category).length}
            </span>
          </li>
        ))}
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              'flex size-7 items-center justify-center rounded-md border text-xs',
              DISABLED,
            )}
          >
            1
          </span>
          Disabled, never sold
          <span className="tabular-nums text-muted-foreground">{seats.length - sold.length}</span>
        </li>
      </ul>
    </div>
  );
}
