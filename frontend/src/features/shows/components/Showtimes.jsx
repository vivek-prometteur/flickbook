import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/lib/formErrors';
import { listShowsForMovie } from '../api/showsApi';
import { formatPaise, localDate, localTime, shortDate } from '../format';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Showtimes of one movie in the city from ?city=, on ?date=. The API lists the upcoming dates
 * that have shows; they are offered as buttons, and without ?date= the API picks the first of
 * them. Times are on each theatre's clock. Each time links to its show page.
 * @param {{ movieId: string }} props
 */
export function Showtimes({ movieId }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const city = searchParams.get('city') ?? '';
  const rawDate = searchParams.get('date') ?? '';
  const date = DATE_PATTERN.test(rawDate) ? rawDate : '';

  const query = useQuery({
    queryKey: ['shows', 'movie', movieId, city, date],
    queryFn: () => listShowsForMovie(movieId, { cityId: city, date: date || undefined }),
    enabled: Boolean(city),
  });

  if (!city) {
    return (
      <p className="text-sm text-muted-foreground">
        <Link to="/" className="underline">
          Pick a city
        </Link>{' '}
        to see showtimes.
      </p>
    );
  }

  const setDate = (value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('date', value);
    else next.delete('date');
    setSearchParams(next, { replace: true });
  };

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Showtimes</h2>
      {query.isSuccess && query.data.dates.length > 0 && (
        <div role="group" aria-label="Date" className="flex flex-wrap gap-2">
          {query.data.dates.map((day) => (
            <button
              key={day}
              type="button"
              aria-pressed={day === query.data.date}
              onClick={() => setDate(day)}
              className={`rounded border px-3 py-1 text-sm ${
                day === query.data.date ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              }`}
            >
              {shortDate(day)}
            </button>
          ))}
        </div>
      )}

      {query.isPending && <p>Loading…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(query.error)}
        </p>
      )}
      {query.isSuccess && query.data.dates.length === 0 && (
        <p className="text-sm text-muted-foreground">No upcoming shows in this city.</p>
      )}
      {query.isSuccess && query.data.dates.length > 0 && query.data.theatres.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No shows on {localDate(query.data.date)}; pick one of the dates above.
        </p>
      )}
      {query.isSuccess &&
        query.data.theatres.map((theatre) => (
          <div key={theatre.id} className="space-y-2 rounded border p-3">
            <div>
              <p className="font-medium">{theatre.name}</p>
              <p className="text-xs text-muted-foreground">
                {theatre.address} · times in {theatre.timezone}
              </p>
            </div>
            <ul className="flex flex-wrap gap-2">
              {theatre.shows.map((show) => (
                <li key={show.id}>
                  <Link
                    to={{ pathname: `/shows/${show.id}`, search: `?city=${city}` }}
                    title={`${show.screen.name} · ${Object.entries(show.prices)
                      .map(([category, paise]) => `${category} ${formatPaise(paise)}`)
                      .join(', ')}`}
                    className="inline-block rounded border px-3 py-1 text-sm hover:bg-muted"
                  >
                    {localTime(show.localStart)}
                    <span className="ml-1 text-xs text-muted-foreground">{show.screen.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
    </section>
  );
}
