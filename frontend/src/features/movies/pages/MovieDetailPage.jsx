import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { getErrorCode } from '@/lib/axios';
import { errorMessage } from '@/lib/formErrors';
import { formatReleaseDate, languageName } from '@/lib/catalogue';
import { getMovie } from '../api/catalogueApi';
import { MoviePoster } from '../components/MoviePoster';

/** "150" → "2h 30m". */
function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours}h`, rest && `${rest}m`].filter(Boolean).join(' ');
}

export function MovieDetailPage() {
  const { movieId } = useParams();
  const { search } = useLocation(); // ?city=, kept for the way back
  const query = useQuery({
    queryKey: ['catalogue', 'movie', movieId],
    queryFn: () => getMovie(movieId),
    // A 404 (unknown, archived) or 400 (malformed id) will not change on retry.
    retry: (count, error) =>
      !['NOT_FOUND', 'VALIDATION_ERROR'].includes(getErrorCode(error)) && count < 2,
  });

  if (query.isPending) return <p>Loading…</p>;
  if (query.isError) {
    const code = getErrorCode(query.error);
    if (code === 'NOT_FOUND' || code === 'VALIDATION_ERROR') return <NotFoundPage />;
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(query.error)}
      </p>
    );
  }

  const movie = query.data;

  return (
    <article className="space-y-6">
      <Link
        to={{ pathname: '/', search }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← All movies
      </Link>
      <div className="flex flex-col gap-6 sm:flex-row">
        <MoviePoster movie={movie} className="w-48 shrink-0" />
        <div className="space-y-3">
          <h1 className="text-3xl font-bold tracking-tight">{movie.title}</h1>
          <p className="text-muted-foreground">
            {movie.certification} · {languageName(movie.language)} ·{' '}
            {formatDuration(movie.durationMinutes)}
          </p>
          <p className="text-sm">
            {movie.status === 'UPCOMING' ? 'Releases' : 'Released'}{' '}
            {formatReleaseDate(movie.releaseDate)}
          </p>
          {movie.description && <p className="max-w-prose">{movie.description}</p>}
          {/* Showtimes and booking arrive with S4-08. */}
          <Button disabled>Showtimes coming soon</Button>
        </div>
      </div>
    </article>
  );
}
