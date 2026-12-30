import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { PageHeader } from '../components/PageHeader';
import { MovieForm } from './MovieForm';
import { emptyMovieForm } from './movieSchema';
import { createMovie } from './moviesApi';

export function MovieCreatePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const onSubmit = async (values) => {
    await createMovie(values);
    await queryClient.invalidateQueries({ queryKey: ['admin', 'movies'] });
    navigate('/admin/movies');
  };

  return (
    <section className="space-y-4">
      <PageHeader title="Add movie" back={{ to: '/admin/movies', name: 'Movies' }} />
      <MovieForm defaultValues={emptyMovieForm} submitLabel="Create movie" onSubmit={onSubmit} />
    </section>
  );
}
