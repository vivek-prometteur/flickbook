import { Skeleton } from '@/components/ui/skeleton';

/** Three cards of the bookings list while it loads. */
export function BookingListSkeleton() {
  return (
    <div className="space-y-4">
      {[0, 1, 2].map((card) => (
        <Skeleton key={card} className="h-44 rounded-lg sm:h-36" />
      ))}
    </div>
  );
}
