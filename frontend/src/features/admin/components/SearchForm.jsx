import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Filters of an admin list. They apply on submit and live in the URL (useUrlFilters).
 * @param {{ fields: Array<{ name: string, label: string, options?: string[], hint?: string,
 *   maxLength?: number }>,
 *   filters: Record<string, string>, onSubmit: (filters: object) => void }} props
 *   A field with options is a select; its first choice is "All".
 */
export function SearchForm({ fields, filters, onSubmit }) {
  const submit = (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    onSubmit(
      Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.trim()])),
    );
  };
  const isFiltered = fields.some(({ name }) => filters[name]);
  const clear = () => onSubmit(Object.fromEntries(fields.map(({ name }) => [name, ''])));
  // Remounted when the URL changes, so that the back button also resets the fields.
  const key = fields.map(({ name }) => filters[name]).join('|');
  return (
    <form key={key} role="search" onSubmit={submit} className="flex flex-wrap items-end gap-3">
      {fields.map(({ name, label, options, hint, maxLength }) => (
        <div key={name} className="min-w-48 flex-1 space-y-2 sm:max-w-xs">
          <Label htmlFor={`filter-${name}`}>{label}</Label>
          {options ? (
            <Select id={`filter-${name}`} name={name} defaultValue={filters[name]}>
              <option value="">All</option>
              {options.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </Select>
          ) : (
            <Input
              id={`filter-${name}`}
              name={name}
              defaultValue={filters[name]}
              placeholder={hint}
              maxLength={maxLength}
              autoComplete="off"
            />
          )}
        </div>
      ))}
      <Button type="submit" variant="outline">
        Search
      </Button>
      {isFiltered && (
        <Button type="button" variant="ghost" onClick={clear}>
          Clear
        </Button>
      )}
    </form>
  );
}
