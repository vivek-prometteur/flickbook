import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { DeleteButton } from '../components/DeleteButton';
import { InlineForm } from '../components/InlineForm';
import { ADMIN_MESSAGES } from '../messages';
import {
  createTheatre,
  deleteTheatre,
  listCities,
  listTheatres,
  updateTheatre,
} from './locationsApi';
import { theatreFormSchema } from './locationSchemas';

const THEATRE_FIELDS = [
  { name: 'name', label: 'Name' },
  { name: 'address', label: 'Address' },
  { name: 'timezone', label: 'Time zone (IANA)' },
];

/** Theatres of one city. */
export function AdminTheatresPage() {
  const { cityId } = useParams();
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState(null);
  const cities = useQuery({ queryKey: ['cities'], queryFn: listCities });
  const query = useQuery({
    queryKey: ['admin', 'theatres', cityId],
    queryFn: () => listTheatres(cityId),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'theatres', cityId] });
  const city = cities.data?.find((item) => item.id === cityId);

  return (
    <section className="space-y-6">
      <Link to="/admin/cities" className="text-sm underline">
        ← Cities
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">
        Theatres{city ? ` in ${city.name}, ${city.state}` : ''}
      </h1>

      <div className="space-y-2 rounded-md border p-4">
        <h2 className="font-semibold">Add theatre</h2>
        <InlineForm
          idPrefix="new-theatre"
          schema={theatreFormSchema}
          fields={THEATRE_FIELDS}
          defaultValues={{ name: '', address: '', timezone: 'Asia/Kolkata' }}
          submitLabel="Add theatre"
          onSubmit={async (values) => {
            await createTheatre({ ...values, cityId });
            await refresh();
          }}
        />
      </div>

      {query.isPending && <p>Loading…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(query.error, ADMIN_MESSAGES)}
        </p>
      )}
      {query.data?.length === 0 && <p>No theatres in this city yet.</p>}
      <ul className="divide-y">
        {query.data?.map((theatre) =>
          editingId === theatre.id ? (
            <li key={theatre.id} className="py-3">
              <InlineForm
                idPrefix={`theatre-${theatre.id}`}
                schema={theatreFormSchema}
                fields={THEATRE_FIELDS}
                defaultValues={{
                  name: theatre.name,
                  address: theatre.address,
                  timezone: theatre.timezone,
                }}
                submitLabel="Save"
                onCancel={() => setEditingId(null)}
                onSubmit={async (values) => {
                  await updateTheatre(theatre.id, values);
                  await refresh();
                  setEditingId(null);
                }}
              />
            </li>
          ) : (
            <li key={theatre.id} className="flex items-center justify-between gap-4 py-2">
              <span>
                <span className="font-medium">{theatre.name}</span>
                <span className="block text-sm text-muted-foreground">
                  {theatre.address} · {theatre.timezone}
                </span>
              </span>
              <span className="shrink-0 space-x-2">
                <Button asChild variant="outline" size="sm">
                  <Link to={`/admin/theatres/${theatre.id}/screens`}>Screens</Link>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditingId(theatre.id)}>
                  Edit
                </Button>
                <DeleteButton
                  label={`theatre "${theatre.name}"`}
                  onDelete={() => deleteTheatre(theatre.id)}
                  onDeleted={refresh}
                />
              </span>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}
