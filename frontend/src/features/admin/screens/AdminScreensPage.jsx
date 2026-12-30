import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { DeleteButton } from '../components/DeleteButton';
import { getTheatre } from '../locations/locationsApi';
import { ADMIN_MESSAGES } from '../messages';
import { deleteScreen, listScreens } from './screensApi';

/** Screens of one theatre. */
export function AdminScreensPage() {
  const { theatreId } = useParams();
  const queryClient = useQueryClient();
  const theatre = useQuery({
    queryKey: ['admin', 'theatre', theatreId],
    queryFn: () => getTheatre(theatreId),
  });
  const query = useQuery({
    queryKey: ['admin', 'screens', theatreId],
    queryFn: () => listScreens(theatreId),
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['admin', 'screens', theatreId] });

  return (
    <section className="space-y-6">
      {theatre.data && (
        <Link to={`/admin/cities/${theatre.data.cityId}/theatres`} className="text-sm underline">
          ← Theatres
        </Link>
      )}
      <div className="flex items-center justify-between">
        <h1 className="type-page">Screens{theatre.data ? ` · ${theatre.data.name}` : ''}</h1>
        <Button asChild>
          <Link to={`/admin/theatres/${theatreId}/screens/new`}>Add screen</Link>
        </Button>
      </div>

      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} messages={ADMIN_MESSAGES} />}
      {query.data?.length === 0 && <EmptyState>No screens yet.</EmptyState>}
      <ul className="divide-y">
        {query.data?.map((screen) => (
          <li key={screen.id} className="flex items-center justify-between py-2">
            <span>
              <span className="font-medium">{screen.name}</span>
              <span className="ml-2 text-sm text-muted-foreground">
                {screen.capacity} seats · layout v{screen.layoutVersion}
              </span>
            </span>
            <span className="space-x-2">
              <Button asChild variant="outline" size="sm">
                <Link to={`/admin/screens/${screen.id}`}>Open</Link>
              </Button>
              <DeleteButton
                label={`screen "${screen.name}"`}
                onDelete={() => deleteScreen(screen.id)}
                onDeleted={refresh}
              />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
