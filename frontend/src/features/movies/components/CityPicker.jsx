import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { listCities } from '../api/catalogueApi';

/**
 * City select. The chosen id lives in the URL (?city=), owned by the page.
 * @param {{ value: string, onChange: (cityId: string) => void, emptyLabel?: string,
 *   className?: string }} props emptyLabel: the choice of no city
 */
export function CityPicker({ value, onChange, emptyLabel = 'All cities', className }) {
  const id = useId();
  const query = useQuery({ queryKey: ['catalogue', 'cities'], queryFn: listCities });
  const cities = query.data ?? [];
  // An id from an old link that no longer exists shows as no city.
  const selected = cities.some((city) => city.id === value) ? value : '';

  return (
    <div className={cn('flex w-full items-center gap-3 sm:w-auto', className)}>
      <Label htmlFor={id}>City</Label>
      <Select
        id={id}
        className="sm:w-56"
        value={selected}
        disabled={query.isPending}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{query.isError ? 'Cities unavailable' : emptyLabel}</option>
        {cities.map((city) => (
          <option key={city.id} value={city.id}>
            {city.name}, {city.state}
          </option>
        ))}
      </Select>
    </div>
  );
}
