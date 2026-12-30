import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { seatCategoryName } from '@/lib/catalogue';
import { isUuid } from '@/lib/uuid';
import { CityPicker } from '@/features/movies/components/CityPicker';
import { listShowsForMovie } from '../api/showsApi';
import { formatPaise, localDate, localTime, shortDate } from '../format';
import { ShowtimesSkeleton, TheatresSkeleton } from './ShowSkeletons';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The days with shows in one row, which scrolls sideways when they do not fit. */
function DateStrip({ dates, selected, onSelect }) {
  const strip = useRef(null);
  // A chosen day further along (from a link, or after a reload) is brought into view.
  useEffect(() => {
    const button = strip.current.querySelector('[aria-pressed=true]');
    if (!button) return;
    const { left, right } = strip.current.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    if (box.left < left) strip.current.scrollLeft -= left - box.left;
    if (box.right > right) strip.current.scrollLeft += box.right - right;
  }, [selected]);

  return (
    // The padding leaves room for the focus outline, which the scroll box would cut off.
    <div
      ref={strip}
      role="group"
      aria-label="Date"
      className="-mx-1 -mt-1 flex gap-2 overflow-x-auto p-1"
    >
      {dates.map((day) => (
        <Button
          key={day}
          variant={day === selected ? 'default' : 'outline'}
          aria-pressed={day === selected}
          onClick={() => onSelect(day)}
          className="tabular-nums"
        >
          {shortDate(day)}
        </Button>
      ))}
    </div>
  );
}

/** One show: when, on which screen and for how much, all of it the link to its seats. */
function ShowtimeLink({ show, search }) {
  const prices = Object.entries(show.prices).sort(([, a], [, b]) => a - b);
  return (
    <Link
      to={{ pathname: `/shows/${show.id}`, search }}
      className="block h-full rounded-md border border-input px-3 py-2 transition-[background-color,border-color] hover:border-primary hover:bg-accent"
    >
      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-lg font-semibold tabular-nums">{localTime(show.localStart)}</span>{' '}
        <span className="min-w-0 text-sm break-words text-muted-foreground">
          {show.screen.name}
        </span>
      </span>{' '}
      <span className="flex flex-wrap gap-x-3 text-xs">
        {prices.map(([category, paise]) => (
          <span key={category} className="whitespace-nowrap">
            <span className="text-muted-foreground">{seatCategoryName(category)}</span>{' '}
            <span className="tabular-nums">{formatPaise(paise)}</span>{' '}
          </span>
        ))}
      </span>
    </Link>
  );
}

function TheatreShows({ theatre, search }) {
  return (
    <section
      aria-label={theatre.name}
      className="space-y-3 rounded-lg border bg-card p-4 break-words"
    >
      <div>
        <h3 className="font-semibold">{theatre.name}</h3>
        <p className="text-sm text-muted-foreground">
          {theatre.address} · times in {theatre.timezone}
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {theatre.shows.map((show) => (
          <li key={show.id}>
            <ShowtimeLink show={show} search={search} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Showtimes of one movie in the city from ?city=, on ?date=. The city is picked here too. The
 * API lists the upcoming dates that have shows; they are offered as buttons, and without ?date=
 * the API picks the first of them. Times are on each theatre's clock.
 * @param {{ movieId: string }} props
 */
export function Showtimes({ movieId }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawCity = searchParams.get('city') ?? '';
  const city = isUuid(rawCity) ? rawCity : '';
  const rawDate = searchParams.get('date') ?? '';
  const date = DATE_PATTERN.test(rawDate) ? rawDate : '';

  const query = useQuery({
    queryKey: ['shows', 'movie', movieId, city, date],
    queryFn: () => listShowsForMovie(movieId, { cityId: city, date: date || undefined }),
    enabled: Boolean(city),
    // On another day of the same city the dates stay; its theatres are loading (see below).
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === movieId && previousQuery.queryKey[3] === city
        ? previous
        : undefined,
  });

  const setCity = (value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('city', value);
    else next.delete('city');
    next.delete('date'); // another city has other dates
    setSearchParams(next, { replace: true });
  };
  const setDate = (value) => {
    const next = new URLSearchParams(searchParams);
    next.set('date', value);
    setSearchParams(next, { replace: true });
  };

  const picker = <CityPicker value={city} onChange={setCity} emptyLabel="Pick a city" />;
  if (!city) {
    return (
      <section className="space-y-4">
        <h2 className="type-section">Showtimes</h2>
        <div className="space-y-4 rounded-lg border bg-card p-4 sm:p-6">
          <p>Pick your city to see where and when this movie is showing.</p>
          {picker}
        </div>
      </section>
    );
  }

  const { data } = query;
  const loadingDay = query.isPlaceholderData; // never the times of the day before
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-section">Showtimes</h2>
        {picker}
      </div>

      {query.isPending && <Loading skeleton={<ShowtimesSkeleton />}>Loading showtimes…</Loading>}
      {query.isError && <LoadError query={query} />}
      {query.isSuccess && data.dates.length === 0 && (
        <EmptyState>No upcoming shows in this city. Try another city.</EmptyState>
      )}
      {query.isSuccess && data.dates.length > 0 && (
        <>
          <DateStrip dates={data.dates} selected={date || data.date} onSelect={setDate} />
          {loadingDay && <Loading skeleton={<TheatresSkeleton />}>Loading showtimes…</Loading>}
          {!loadingDay && data.theatres.length === 0 && (
            <EmptyState>
              No shows on {localDate(data.date)}. Pick one of the dates above.
            </EmptyState>
          )}
          {!loadingDay &&
            data.theatres.map((theatre) => (
              <TheatreShows key={theatre.id} theatre={theatre} search={`?city=${city}`} />
            ))}
        </>
      )}
    </section>
  );
}
