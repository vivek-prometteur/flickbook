import { Skeleton } from '@/components/ui/skeleton';
import { movieGridClassName } from './movieGrid';

/** The movie grid while it loads: the shape of MovieCard, two rows on a wide screen. */
export function MovieGridSkeleton() {
  return (
    <div className={movieGridClassName}>
      {Array.from({ length: 10 }, (_, index) => (
        <div key={index} className="space-y-2">
          <Skeleton className="aspect-[2/3]" />
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}
