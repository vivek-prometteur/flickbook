import { Link } from 'react-router';
import { languageName } from '@/lib/catalogue';
import { MoviePoster } from './MoviePoster';

/** @param {{ movie: object, search: string }} props `search` carries ?city= to the detail page. */
export function MovieCard({ movie, search }) {
  return (
    <Link
      to={{ pathname: `/movies/${movie.id}`, search }}
      className="group block space-y-2 rounded-md"
    >
      <MoviePoster movie={movie} />
      <div>
        <p className="line-clamp-2 font-medium break-words group-hover:underline">{movie.title}</p>
        <p className="text-sm text-muted-foreground">
          {movie.certification} · {languageName(movie.language)}
        </p>
      </div>
    </Link>
  );
}
