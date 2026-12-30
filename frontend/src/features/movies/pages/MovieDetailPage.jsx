import { PageTitle } from '@/components/common/PageTitle';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { LoadError, Loading } from '@/components/common/QueryState';
import { getErrorCode } from '@/lib/axios';
import { formatReleaseDate, languageName } from '@/lib/catalogue';
import { getMovie } from '../api/catalogueApi';
import { MovieHeaderSkeleton } from '../components/MovieHeaderSkeleton';
import { MoviePoster } from '../components/MoviePoster';
import { PosterBackdrop } from '../components/PosterBackdrop';
import { Showtimes } from '@/features/shows/components/Showtimes';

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

  if (query.isPending) {
    return <Loading skeleton={<MovieHeaderSkeleton />}>Loading movie…</Loading>;
  }
  if (query.isError) {
    const code = getErrorCode(query.error);
    if (code === 'NOT_FOUND' || code === 'VALIDATION_ERROR') return <NotFoundPage />;
    return <LoadError query={query} />;
  }

  const movie = query.data;

  return (
    <article className="space-y-6">
      <Link
        to={{ pathname: '/', search }}
        className="inline-flex items-center gap-1.5 py-2 text-sm pointer-coarse:py-3 text-muted-foreground hover:text-foreground hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All movies
      </Link>
      {/* All text in the foreground colour: the muted one would be too faint on some posters. */}
      <header className="relative isolate grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-4 overflow-hidden rounded-lg border bg-card p-4 sm:grid-cols-[12rem_minmax(0,1fr)] sm:grid-rows-[auto_1fr] sm:gap-x-6 sm:p-6">
        <PosterBackdrop posterUrl={movie.posterUrl} />
        <MoviePoster movie={movie} className="self-start sm:row-span-2" />
        <div className="space-y-2">
          <PageTitle>{movie.title}</PageTitle>
          <h1 className="type-movie break-words">{movie.title}</h1>
          <p>
            {movie.certification} · {languageName(movie.language)} ·{' '}
            {formatDuration(movie.durationMinutes)}
          </p>
          <p className="text-sm">
            {movie.status === 'UPCOMING' ? 'Releases' : 'Released'}{' '}
            {formatReleaseDate(movie.releaseDate)}
          </p>
        </div>
        {movie.description && (
          <p className="col-span-2 max-w-prose break-words sm:col-span-1 sm:col-start-2">
            {movie.description}
          </p>
        )}
      </header>
      <Showtimes movieId={movie.id} />
    </article>
  );
}
