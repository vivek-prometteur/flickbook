import { useQuery } from '@tanstack/react-query';
import { selectClassName } from '@/components/common/SelectField';
import { listCities } from '../api/catalogueApi';

/** City select. The chosen id lives in the URL (?city=), owned by the page. */
export function CityPicker({ value, onChange }) {
  const query = useQuery({ queryKey: ['catalogue', 'cities'], queryFn: listCities });
  const cities = query.data ?? [];
  // An id from an old link that no longer exists shows as "All cities".
  const selected = cities.some((city) => city.id === value) ? value : '';

  return (
    <select
      aria-label="City"
      className={`${selectClassName} w-56`}
      value={selected}
      disabled={query.isPending}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{query.isError ? 'Cities unavailable' : 'All cities'}</option>
      {cities.map((city) => (
        <option key={city.id} value={city.id}>
          {city.name}, {city.state}
        </option>
      ))}
    </select>
  );
}
