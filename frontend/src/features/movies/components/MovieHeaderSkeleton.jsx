import { Skeleton } from '@/components/ui/skeleton';

/** The movie page while it loads: way back, poster and text. */
export function MovieHeaderSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-28" />
      <div className="flex gap-4 rounded-lg border bg-card p-4 sm:gap-6 sm:p-6">
        <Skeleton className="aspect-[2/3] w-24 shrink-0 sm:w-48" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-9 w-3/4" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      </div>
    </div>
  );
}
