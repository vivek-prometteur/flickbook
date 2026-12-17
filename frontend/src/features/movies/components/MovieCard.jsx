import { Link } from 'react-router';
import { formatReleaseDate, languageName } from '@/lib/catalogue';
import { MoviePoster } from './MoviePoster';

/** @param {{ movie: object, search: string }} props `search` carries ?city= to the detail page. */
export function MovieCard({ movie, search }) {
  return (
    <Link
      to={{ pathname: `/movies/${movie.id}`, search }}
      className="group block space-y-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <MoviePoster movie={movie} />
      <div>
        <p className="font-medium group-hover:underline">{movie.title}</p>
        <p className="text-sm text-muted-foreground">
          {movie.certification} · {languageName(movie.language)}
          {movie.status === 'UPCOMING' && ` · Releases ${formatReleaseDate(movie.releaseDate)}`}
        </p>
      </div>
    </Link>
  );
}
