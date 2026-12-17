import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { DeleteButton } from '../components/DeleteButton';
import { InlineForm } from '../components/InlineForm';
import { ADMIN_MESSAGES } from '../messages';
import { createCity, deleteCity, listCities, updateCity } from './locationsApi';
import { cityFormSchema } from './locationSchemas';

const CITY_FIELDS = [
  { name: 'name', label: 'City' },
  { name: 'state', label: 'State' },
];

export function AdminCitiesPage() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState(null);
  const query = useQuery({ queryKey: ['cities'], queryFn: listCities });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['cities'] });

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Cities</h1>

      <div className="space-y-2 rounded-md border p-4">
        <h2 className="font-semibold">Add city</h2>
        <InlineForm
          idPrefix="new-city"
          schema={cityFormSchema}
          fields={CITY_FIELDS}
          defaultValues={{ name: '', state: '' }}
          submitLabel="Add city"
          onSubmit={async (values) => {
            await createCity(values);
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
      {query.data?.length === 0 && <p>No cities yet.</p>}
      <ul className="divide-y">
        {query.data?.map((city) =>
          editingId === city.id ? (
            <li key={city.id} className="py-3">
              <InlineForm
                idPrefix={`city-${city.id}`}
                schema={cityFormSchema}
                fields={CITY_FIELDS}
                defaultValues={{ name: city.name, state: city.state }}
                submitLabel="Save"
                onCancel={() => setEditingId(null)}
                onSubmit={async (values) => {
                  await updateCity(city.id, values);
                  await refresh();
                  setEditingId(null);
                }}
              />
            </li>
          ) : (
            <li key={city.id} className="flex items-center justify-between py-2">
              <span>
                {city.name}, {city.state}
              </span>
              <span className="space-x-2">
                <Button asChild variant="outline" size="sm">
                  <Link to={`/admin/cities/${city.id}/theatres`}>Theatres</Link>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditingId(city.id)}>
                  Edit
                </Button>
                <DeleteButton
                  label={`city "${city.name}"`}
                  onDelete={() => deleteCity(city.id)}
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
