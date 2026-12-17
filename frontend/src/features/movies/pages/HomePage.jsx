import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectClassName } from '@/components/common/SelectField';
import { errorMessage } from '@/lib/formErrors';
import { LANGUAGES } from '@/lib/catalogue';
import { listMovies } from '../api/catalogueApi';
import { CityPicker } from '../components/CityPicker';
import { MovieCard } from '../components/MovieCard';

const PAGE_SIZE = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS_OPTIONS = [
  { value: '', label: 'All movies' },
  { value: 'ACTIVE', label: 'Now showing' },
  { value: 'UPCOMING', label: 'Coming soon' },
];

/**
 * City, filters and page live in the URL, so a reload, the back button or a shared link shows
 * the same list. Values the API would reject (a bad city id, an unknown language) are dropped
 * here instead of turning the page into an error.
 */
function useCatalogueParams() {
  const [searchParams, setSearchParams] = useSearchParams();
  const city = searchParams.get('city') ?? '';
  const language = searchParams.get('language') ?? '';
  const status = searchParams.get('status') ?? '';
  const params = {
    city: UUID.test(city) ? city : '',
    search: (searchParams.get('search') ?? '').trim().slice(0, 100),
    language: LANGUAGES.some((option) => option.value === language) ? language : '',
    status: STATUS_OPTIONS.some((option) => option.value === status) ? status : '',
    page: Math.min(1000, Math.max(1, Math.trunc(Number(searchParams.get('page'))) || 1)),
  };
  const update = (changes) => {
    const next = { ...params, ...changes };
    const query = {};
    if (next.city) query.city = next.city;
    if (next.search) query.search = next.search;
    if (next.language) query.language = next.language;
    if (next.status) query.status = next.status;
    if (next.page > 1) query.page = String(next.page);
    setSearchParams(query);
  };
  return [params, update];
}

export function HomePage() {
  const [params, updateParams] = useCatalogueParams();
  const query = useQuery({
    queryKey: ['catalogue', 'movies', params],
    queryFn: () =>
      listMovies({
        // No effect until S4-08 (movies with bookable shows in the city); sent now so the
        // list narrows by itself once the API applies it.
        cityId: params.city || undefined,
        search: params.search || undefined,
        language: params.language || undefined,
        status: params.status || undefined,
        page: params.page,
        pageSize: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });

  const onSearch = (event) => {
    event.preventDefault();
    const search = new FormData(event.currentTarget).get('search').trim();
    updateParams({ search, page: 1 });
  };

  // Keeps ?city= on links to a movie, so its page (and showtimes, from S4) use the same city.
  const cardSearch = params.city ? `?city=${params.city}` : '';
  const pagination = query.data?.pagination;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Book movie tickets</h1>
        <CityPicker value={params.city} onChange={(city) => updateParams({ city, page: 1 })} />
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <form onSubmit={onSearch} role="search" className="flex gap-2">
          {/* key resets the box when the URL changes (back button). */}
          <Input
            key={params.search}
            name="search"
            defaultValue={params.search}
            placeholder="Search movies"
            aria-label="Search movies"
            maxLength={100}
            className="w-56"
          />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        <select
          aria-label="Show"
          className={`${selectClassName} w-40`}
          value={params.status}
          onChange={(event) => updateParams({ status: event.target.value, page: 1 })}
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Language"
          className={`${selectClassName} w-40`}
          value={params.language}
          onChange={(event) => updateParams({ language: event.target.value, page: 1 })}
        >
          <option value="">All languages</option>
          {LANGUAGES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {query.isPending && <p>Loading movies…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(query.error)}
        </p>
      )}
      {query.data && query.data.movies.length === 0 && (
        <p className="text-muted-foreground">No movies match these filters.</p>
      )}
      {query.data && query.data.movies.length > 0 && (
        <ul className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {query.data.movies.map((movie) => (
            <li key={movie.id}>
              <MovieCard movie={movie} search={cardSearch} />
            </li>
          ))}
        </ul>
      )}

      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-2 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={params.page <= 1}
            onClick={() => updateParams({ page: params.page - 1 })}
          >
            Previous
          </Button>
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={params.page >= pagination.totalPages}
            onClick={() => updateParams({ page: params.page + 1 })}
          >
            Next
          </Button>
        </nav>
      )}
    </section>
  );
}
