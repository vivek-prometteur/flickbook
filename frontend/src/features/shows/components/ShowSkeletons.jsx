import { Skeleton } from '@/components/ui/skeleton';

const times = (count) => Array.from({ length: count }, (_, index) => index);

/** Two theatres with their times. */
export function TheatresSkeleton() {
  return (
    <div className="space-y-3">
      {times(2).map((theatre) => (
        <Skeleton key={theatre} className="h-36" />
      ))}
    </div>
  );
}

/** Dates and theatres. */
export function ShowtimesSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-hidden">
        {times(3).map((day) => (
          <Skeleton key={day} className="h-10 w-28 shrink-0 pointer-coarse:h-11" />
        ))}
      </div>
      <TheatresSkeleton />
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
