import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Pagination } from '@/components/common/Pagination';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { MOVIE_STATUSES, formatReleaseDate, languageName } from '@/lib/catalogue';
import { useUrlFilters } from '@/lib/useUrlFilters';
import { PageHeader } from '../components/PageHeader';
import { SearchForm } from '../components/SearchForm';
import { Table } from '../components/Table';
import { ADMIN_MESSAGES } from '../messages';
import { ArchiveMovie } from './ArchiveMovie';
import { listMovies } from './moviesApi';

const PAGE_SIZE = 20;
const FIELDS = [
  { name: 'search', label: 'Title', maxLength: 100 },
  { name: 'status', label: 'Status', options: MOVIE_STATUSES },
];
const TONES = { ACTIVE: 'good', UPCOMING: 'waiting' };

export function AdminMoviesPage() {
  const [filters, update] = useUrlFilters(['search', 'status']);
  const query = useQuery({
    queryKey: ['admin', 'movies', filters],
    queryFn: () =>
      listMovies({
        search: filters.search || undefined,
        status: filters.status || undefined,
        page: filters.page,
        pageSize: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });
  const movies = query.data?.movies ?? [];

  return (
    <section className="space-y-4">
      <PageHeader title="Movies">
        <Button asChild>
          <Link to="/admin/movies/new">Add movie</Link>
        </Button>
      </PageHeader>
      <SearchForm fields={FIELDS} filters={filters} onSubmit={update} />
      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} messages={ADMIN_MESSAGES} />}
      {query.data && movies.length === 0 && <EmptyState>No movies found.</EmptyState>}
      {movies.length > 0 && (
        <Table
          label="Movies"
          columns={['Title', 'Language', 'Release', 'Certificate', 'Status', 'Actions']}
        >
          {movies.map((movie) => (
            <tr key={movie.id}>
              <td className="min-w-48 font-medium">{movie.title}</td>
              <td>{languageName(movie.language)}</td>
              <td className="whitespace-nowrap">{formatReleaseDate(movie.releaseDate)}</td>
              <td className="whitespace-nowrap">{movie.certification}</td>
              <td>
                <StatusBadge tone={TONES[movie.status]}>{movie.status}</StatusBadge>
              </td>
              <td>
                <div className="flex gap-2">
                  {!movie.archivedAt && (
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/admin/movies/${movie.id}/edit`}>Edit</Link>
                    </Button>
                  )}
                  <ArchiveMovie movie={movie} />
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Pagination pagination={query.data?.pagination} onPage={(page) => update({ page })} />
    </section>
  );
}
