import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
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
        <h1 className="text-2xl font-bold tracking-tight">
          Screens{theatre.data ? ` · ${theatre.data.name}` : ''}
        </h1>
        <Button asChild>
          <Link to={`/admin/theatres/${theatreId}/screens/new`}>Add screen</Link>
        </Button>
      </div>

      {query.isPending && <p>Loading…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(query.error, ADMIN_MESSAGES)}
        </p>
      )}
      {query.data?.length === 0 && <p>No screens yet.</p>}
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
