import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { errorMessage } from '@/lib/formErrors';
import { ADMIN_MESSAGES } from '../messages';
import { MovieForm } from './MovieForm';
import { movieToForm } from './movieSchema';
import { getMovie, updateMovie } from './moviesApi';

export function MovieEditPage() {
  const { movieId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['admin', 'movie', movieId],
    queryFn: () => getMovie(movieId),
  });

  const onSubmit = async (values) => {
    await updateMovie(movieId, values);
    await queryClient.invalidateQueries({ queryKey: ['admin', 'movies'] });
    await queryClient.invalidateQueries({ queryKey: ['admin', 'movie', movieId] });
    navigate('/admin/movies');
  };

  return (
    <section className="space-y-4">
      <Link to="/admin/movies" className="text-sm underline">
        ← Movies
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">Edit movie</h1>
      {query.isPending && <p>Loading…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(query.error, ADMIN_MESSAGES)}
        </p>
      )}
      {query.data?.archivedAt && (
        <p role="alert" className="text-destructive">
          {ADMIN_MESSAGES.MOVIE_ARCHIVED}
        </p>
      )}
      {query.data && !query.data.archivedAt && (
        <MovieForm
          defaultValues={movieToForm(query.data)}
          submitLabel="Save changes"
          onSubmit={onSubmit}
        />
      )}
    </section>
  );
}
