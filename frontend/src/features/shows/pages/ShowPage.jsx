import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { getErrorCode } from '@/lib/axios';
import { errorMessage } from '@/lib/formErrors';
import { getSeatMap, getShow } from '../api/showsApi';
import { ShowSeatMap } from '../components/ShowSeatMap';
import { localDate, localTime } from '../format';

const NOT_FOUND_CODES = ['SHOW_NOT_FOUND', 'VALIDATION_ERROR'];
// A 404 (unknown show, archived movie) or 400 (malformed id) will not change on retry.
const retry = (count, error) => !NOT_FOUND_CODES.includes(getErrorCode(error)) && count < 2;

/** Show details and its read-only seat map (S4-10). Booking arrives in Sprint 5. */
export function ShowPage() {
  const { showId } = useParams();
  const { search } = useLocation(); // ?city=, kept for the way back
  const show = useQuery({
    queryKey: ['shows', 'detail', showId],
    queryFn: () => getShow(showId),
    retry,
  });
  const seatMap = useQuery({
    queryKey: ['shows', 'seats', showId],
    queryFn: () => getSeatMap(showId),
    retry,
  });

  if (show.isPending) return <p>Loading…</p>;
  if (show.isError) {
    if (NOT_FOUND_CODES.includes(getErrorCode(show.error))) return <NotFoundPage />;
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(show.error)}
      </p>
    );
  }

  const { movie, theatre, screen } = show.data;

  return (
    <article className="space-y-6">
      <Link
        to={{ pathname: `/movies/${movie.id}`, search }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← {movie.title}
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{movie.title}</h1>
        <p>
          {localDate(show.data.localStart)} · {localTime(show.data.localStart)}–
          {localTime(show.data.localEnd)}{' '}
          <span className="text-xs text-muted-foreground">({show.data.timezone})</span>
        </p>
        <p className="text-sm text-muted-foreground">
          {theatre.name} · {screen.name} · {theatre.address}
        </p>
        {!show.data.bookable && (
          <p className="text-sm font-medium text-destructive">Booking is closed for this show.</p>
        )}
      </div>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Seats</h2>
        {seatMap.isPending && <p>Loading seats…</p>}
        {seatMap.isError && (
          <p role="alert" className="text-destructive">
            {errorMessage(seatMap.error)}
          </p>
        )}
        {seatMap.isSuccess && <ShowSeatMap seats={seatMap.data.seats} />}
        <p className="text-xs text-muted-foreground">Seat selection and booking coming soon.</p>
      </section>
    </article>
  );
}
