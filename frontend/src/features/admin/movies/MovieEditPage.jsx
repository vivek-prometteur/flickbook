import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { FormError } from '@/components/common/FormError';
import { LoadError, Loading } from '@/components/common/QueryState';
import { PageHeader } from '../components/PageHeader';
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
      <PageHeader
        title="Edit movie"
        note={query.data?.title}
        back={{ to: '/admin/movies', name: 'Movies' }}
      />
      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} messages={ADMIN_MESSAGES} />}
      {query.data?.archivedAt && <FormError error={{ message: ADMIN_MESSAGES.MOVIE_ARCHIVED }} />}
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
