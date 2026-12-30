import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { DeleteButton } from '../components/DeleteButton';
import { PageHeader } from '../components/PageHeader';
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
      <PageHeader
        title="Screens"
        note={theatre.data?.name}
        back={
          theatre.data && {
            to: `/admin/cities/${theatre.data.cityId}/theatres`,
            name: 'Theatres',
          }
        }
      >
        <Button asChild>
          <Link to={`/admin/theatres/${theatreId}/screens/new`}>Add screen</Link>
        </Button>
      </PageHeader>

      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} messages={ADMIN_MESSAGES} />}
      {query.data?.length === 0 && <EmptyState>No screens yet.</EmptyState>}
      <ul className="divide-y rounded-lg border bg-card empty:hidden">
        {query.data?.map((screen) => (
          <li key={screen.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span>
              <span className="font-medium">{screen.name}</span>
              <span className="block text-sm text-muted-foreground">
                {screen.capacity} seats · layout v{screen.layoutVersion}
              </span>
            </span>
            <span className="flex flex-wrap gap-2">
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
