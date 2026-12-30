import { Skeleton } from '@/components/ui/skeleton';

const times = (count) => Array.from({ length: count }, (_, index) => index);

/** Dates and two theatres with their times. */
export function ShowtimesSkeleton() {
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {times(3).map((day) => (
          <Skeleton key={day} className="h-8 w-24" />
        ))}
      </div>
      {times(2).map((theatre) => (
        <Skeleton key={theatre} className="h-28" />
      ))}
    </div>
  );
}

/** A block of seats; the real size of the hall is not known yet. */
export function SeatMapSkeleton() {
  return (
    <div className="space-y-3 overflow-hidden">
      <Skeleton className="mx-auto h-5 w-2/3" />
      <div className="mx-auto grid w-fit grid-cols-10 gap-1">
        {times(60).map((seat) => (
          <Skeleton key={seat} className="size-8 pointer-coarse:size-11" />
        ))}
      </div>
    </div>
  );
}
