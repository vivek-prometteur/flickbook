import { useQueryClient } from '@tanstack/react-query';
import { ReasonDialog } from '../components/ReasonDialog';
import { setMovieArchived } from './moviesApi';

/** Archives a movie, or brings an archived one back. */
export function ArchiveMovie({ movie }) {
  const queryClient = useQueryClient();
  const archive = !movie.archivedAt;
  const label = archive ? 'Archive' : 'Unarchive';
  return (
    <ReasonDialog
      label={label}
      title={`${label} "${movie.title}"?`}
      onSubmit={async (reason) => {
        await setMovieArchived({ movieId: movie.id, archive, reason });
        await queryClient.invalidateQueries({ queryKey: ['admin', 'movies'] });
      }}
    >
      {archive ? (
        <>
          <p>Customers no longer find this movie or its shows.</p>
          <p>Its shows are not cancelled and nobody is refunded. You can unarchive it later.</p>
        </>
      ) : (
        <p>Customers find this movie and its shows again.</p>
      )}
    </ReasonDialog>
  );
}
