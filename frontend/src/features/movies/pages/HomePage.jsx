import { PageTitle } from '@/components/common/PageTitle';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Pagination } from '@/components/common/Pagination';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { LANGUAGES } from '@/lib/catalogue';
import { cn } from '@/lib/utils';
import { isUuid } from '@/lib/uuid';
import { listMovies } from '../api/catalogueApi';
import { CityPicker } from '../components/CityPicker';
import { MovieCard } from '../components/MovieCard';
import { movieGridClassName } from '../components/movieGrid';
import { MovieGridSkeleton } from '../components/MovieGridSkeleton';

const PAGE_SIZE = 20;
const STATUS_OPTIONS = [
  { value: '', label: 'All' },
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
    city: isUuid(city) ? city : '',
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
        cityId: params.city || undefined, // only movies with bookable shows there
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

  // Keeps ?city= on links to a movie, so its showtimes are for the same city.
  const cardSearch = params.city ? `?city=${params.city}` : '';
  const hasFilters = Boolean(params.search || params.language || params.status);

  // What to say and offer when the list is empty: the likeliest reason first.
  let emptyText = 'No movies to show here yet.';
  let emptyAction = null;
  if (params.page > 1) {
    emptyText = 'There are no movies on this page.';
    emptyAction = (
      <Button variant="outline" onClick={() => updateParams({ page: 1 })}>
        Go to the first page
      </Button>
    );
  } else if (hasFilters) {
    emptyText = params.city
      ? 'No movies with upcoming shows in this city match these filters.'
      : 'No movies match these filters.';
    emptyAction = (
      <Button
        variant="outline"
        onClick={() => updateParams({ search: '', language: '', status: '', page: 1 })}
      >
        Clear filters
      </Button>
    );
  } else if (params.city) {
    emptyText = 'No movies have upcoming shows in this city.';
    emptyAction = (
      <Button variant="outline" onClick={() => updateParams({ city: '' })}>
        Show all cities
      </Button>
    );
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageTitle>Movies</PageTitle>
        <h1 className="type-page">Book movie tickets</h1>
        <CityPicker value={params.city} onChange={(city) => updateParams({ city, page: 1 })} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div role="group" aria-label="Show" className="flex w-full gap-2 sm:w-auto">
          {STATUS_OPTIONS.map(({ value, label }) => (
            <Button
              key={value}
              variant={value === params.status ? 'default' : 'outline'}
              aria-pressed={value === params.status}
              onClick={() => updateParams({ status: value, page: 1 })}
              className="flex-1 px-2 sm:flex-none sm:px-4"
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="flex w-full flex-wrap gap-2 md:w-auto">
          <form onSubmit={onSearch} role="search" className="flex w-full gap-2 sm:w-auto">
            {/* key resets the box when the URL changes (back button). */}
            <Input
              key={params.search}
              type="search"
              name="search"
              defaultValue={params.search}
              placeholder="Search movies"
              aria-label="Search movies"
              maxLength={100}
              className="sm:w-56"
            />
            <Button type="submit" variant="outline">
              Search
            </Button>
          </form>
          <Select
            aria-label="Language"
            className="sm:w-44"
            value={params.language}
            onChange={(event) => updateParams({ language: event.target.value, page: 1 })}
          >
            <option value="">All languages</option>
            {LANGUAGES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {query.isPending && <Loading skeleton={<MovieGridSkeleton />}>Loading movies…</Loading>}
      {query.isError && <LoadError query={query} />}
      {query.data?.movies.length === 0 && <EmptyState action={emptyAction}>{emptyText}</EmptyState>}
      {query.data && query.data.movies.length > 0 && (
        <ul
          aria-busy={query.isPlaceholderData}
          className={cn(movieGridClassName, query.isPlaceholderData && 'opacity-60')}
        >
          {query.data.movies.map((movie) => (
            <li key={movie.id}>
              <MovieCard movie={movie} search={cardSearch} />
            </li>
          ))}
        </ul>
      )}

      <Pagination
        pagination={query.data?.pagination}
        onPage={(page) => {
          updateParams({ page });
          window.scrollTo(0, 0);
        }}
      />
    </section>
  );
}
