import { PageTitle } from '@/components/common/PageTitle';
import { ArrowLeft, CalendarDays, CalendarX2, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { languageName } from '@/lib/catalogue';
import { MoviePoster } from '@/features/movies/components/MoviePoster';
import { localDate, localTime } from '../format';

/**
 * What, when and where of a show, and why it cannot be booked if so.
 * @param {{ show: object, search: string }} props `search`: the page's own query (?city=), kept
 *   for the way back; without it the theatre's city is used, so that showtimes are listed.
 */
export function ShowHeader({ show, search }) {
  const { movie, theatre, screen } = show;
  const showtimes = {
    pathname: `/movies/${movie.id}`,
    search: new URLSearchParams(search).has('city') ? search : `?city=${theatre.cityId}`,
  };
  return (
    <header className="space-y-4">
      <Link
        to={showtimes}
        className="inline-flex items-center gap-1.5 py-2 text-sm pointer-coarse:py-3 text-muted-foreground hover:text-foreground hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All showtimes
      </Link>

      <div className="flex gap-4 md:gap-6">
        {movie.posterUrl && (
          <MoviePoster movie={movie} className="w-20 shrink-0 self-start md:w-28" />
        )}
        <div className="min-w-0 space-y-3">
          <div className="space-y-1">
            <PageTitle>{`Seats: ${movie.title}`}</PageTitle>
            <h1 className="type-page break-words">{movie.title}</h1>
            <p className="text-sm text-muted-foreground">
              {movie.certification} · {languageName(movie.language)}
            </p>
          </div>
          <p className="flex items-start gap-2">
            <CalendarDays
              aria-hidden="true"
              className="mt-1 size-5 shrink-0 text-muted-foreground"
            />
            <span>
              <span className="text-lg font-semibold tabular-nums">
                {localDate(show.localStart)}, {localTime(show.localStart)}
              </span>{' '}
              <span className="block text-sm text-muted-foreground tabular-nums">
                Ends {localTime(show.localEnd)} · times in {show.timezone}
              </span>
            </span>
          </p>
          <p className="flex items-start gap-2">
            <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words">
              <span className="font-medium">
                {theatre.name} · {screen.name}
              </span>{' '}
              <span className="block text-sm text-muted-foreground">{theatre.address}</span>
            </span>
          </p>
        </div>
      </div>

      {!show.bookable && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/5 p-4">
          <p className="flex items-start gap-2 font-medium text-warning">
            <CalendarX2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            {show.status === 'CANCELLED'
              ? 'This show has been cancelled.'
              : 'Booking is closed for this show.'}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to={showtimes}>See other showtimes</Link>
          </Button>
        </div>
      )}
    </header>
  );
}
