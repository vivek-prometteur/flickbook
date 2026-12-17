import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectClassName } from '@/components/common/SelectField';
import { errorMessage } from '@/lib/formErrors';
import { MOVIE_STATUSES, languageName } from '@/lib/catalogue';
import { ADMIN_MESSAGES } from '../messages';
import { listMovies, setMovieArchived } from './moviesApi';

const PAGE_SIZE = 20;

/** Filters and page live in the URL, so a reload or a shared link shows the same list. */
function useListParams() {
  const [searchParams, setSearchParams] = useSearchParams();
  const params = {
    search: searchParams.get('search') ?? '',
    status: searchParams.get('status') ?? '',
    page: Math.max(1, Number(searchParams.get('page')) || 1),
  };
  const update = (changes) => {
    const next = { ...params, ...changes };
    const query = {};
    if (next.search) query.search = next.search;
    if (next.status) query.status = next.status;
    if (next.page > 1) query.page = String(next.page);
    setSearchParams(query);
  };
  return [params, update];
}

function ArchiveButton({ movie }) {
  const queryClient = useQueryClient();
  const archive = !movie.archivedAt;
  const mutation = useMutation({
    mutationFn: setMovieArchived,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'movies'] }),
    onError: (error) => window.alert(errorMessage(error, ADMIN_MESSAGES)),
  });

  const onClick = () => {
    const reason = window.prompt(
      `${archive ? 'Archive' : 'Unarchive'} "${movie.title}"? Reason (at least 3 characters):`,
    );
    if (reason === null) return;
    if (reason.trim().length < 3) {
      window.alert('The reason must be at least 3 characters.');
      return;
    }
    mutation.mutate({ movieId: movie.id, archive, reason: reason.trim() });
  };

  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={mutation.isPending}>
      {archive ? 'Archive' : 'Unarchive'}
    </Button>
  );
}

export function AdminMoviesPage() {
  const [params, updateParams] = useListParams();
  const query = useQuery({
    queryKey: ['admin', 'movies', params],
    queryFn: () =>
      listMovies({
        search: params.search || undefined,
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

  const pagination = query.data?.pagination;

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Movies</h1>
        <Button asChild>
          <Link to="/admin/movies/new">Add movie</Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <form onSubmit={onSearch} className="flex gap-2">
          {/* key resets the box when the URL changes (back button). */}
          <Input
            key={params.search}
            name="search"
            defaultValue={params.search}
            placeholder="Search title"
            aria-label="Search title"
            maxLength={100}
            className="w-56"
          />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        <select
          aria-label="Status"
          className={`${selectClassName} w-40`}
          value={params.status}
          onChange={(event) => updateParams({ status: event.target.value, page: 1 })}
        >
          <option value="">All statuses</option>
          {MOVIE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      </div>

      {query.isPending && <p>Loading…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(query.error, ADMIN_MESSAGES)}
        </p>
      )}
      {query.data && query.data.movies.length === 0 && <p>No movies found.</p>}
      {query.data && query.data.movies.length > 0 && (
        <table className="w-full text-left text-sm">
          <thead className="border-b">
            <tr>
              <th className="py-2">Title</th>
              <th>Language</th>
              <th>Release</th>
              <th>Cert.</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {query.data.movies.map((movie) => (
              <tr key={movie.id} className="border-b">
                <td className="py-2">{movie.title}</td>
                <td>{languageName(movie.language)}</td>
                <td>{movie.releaseDate}</td>
                <td>{movie.certification}</td>
                <td>{movie.status}</td>
                <td className="space-x-2 text-right">
                  {!movie.archivedAt && (
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/admin/movies/${movie.id}/edit`}>Edit</Link>
                    </Button>
                  )}
                  <ArchiveButton movie={movie} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={params.page <= 1}
            onClick={() => updateParams({ page: params.page - 1 })}
          >
            Previous
          </Button>
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.totalItems} movies)
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={params.page >= pagination.totalPages}
            onClick={() => updateParams({ page: params.page + 1 })}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
