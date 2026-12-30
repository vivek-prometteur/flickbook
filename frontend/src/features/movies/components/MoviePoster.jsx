import { useState } from 'react';
import { Film } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Poster with a fallback (spec 12.1.7): shown when the movie has no poster or the image fails
 * to load. 2:3 box either way, so the grid does not jump.
 */
export function MoviePoster({ movie, className }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const showImage = movie.posterUrl && failedUrl !== movie.posterUrl;

  return (
    <div className={cn('aspect-[2/3] overflow-hidden rounded-md bg-muted', className)}>
      {showImage ? (
        <img
          src={movie.posterUrl}
          alt={`${movie.title} poster`}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setFailedUrl(movie.posterUrl)}
        />
      ) : (
        <div
          role="img"
          aria-label={`${movie.title} (no poster)`}
          className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center text-sm font-medium text-muted-foreground"
        >
          <Film aria-hidden="true" className="size-6 shrink-0" />
          <span className="line-clamp-4 max-w-full break-words">{movie.title}</span>
        </div>
      )}
    </div>
  );
}
