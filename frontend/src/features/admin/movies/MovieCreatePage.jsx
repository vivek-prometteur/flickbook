import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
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
      <Link to="/admin/movies" className="text-sm underline">
        ← Movies
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">Add movie</h1>
      <MovieForm defaultValues={emptyMovieForm} submitLabel="Create movie" onSubmit={onSubmit} />
    </section>
  );
}
