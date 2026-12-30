import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { DeleteButton } from '../components/DeleteButton';
import { InlineForm } from '../components/InlineForm';
import { PageHeader } from '../components/PageHeader';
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
      <PageHeader title="Cities" />

      <div className="space-y-3 rounded-lg border bg-card p-4">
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

      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} messages={ADMIN_MESSAGES} />}
      {query.data?.length === 0 && <EmptyState>No cities yet.</EmptyState>}
      <ul className="divide-y rounded-lg border bg-card empty:hidden">
        {query.data?.map((city) =>
          editingId === city.id ? (
            <li key={city.id} className="p-4">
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
            <li key={city.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <span>
                <span className="font-medium">{city.name}</span>, {city.state}
              </span>
              <span className="flex flex-wrap gap-2">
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
