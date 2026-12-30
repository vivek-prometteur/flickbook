import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { selectClassName } from '@/components/common/SelectField';

/**
 * Filters of an admin list. They apply on submit and live in the URL (useUrlFilters).
 * @param {{ fields: Array<{ name: string, label: string, options?: string[], hint?: string }>,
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
  // Remounted when the URL changes, so that the back button also resets the fields.
  const key = fields.map(({ name }) => filters[name]).join('|');
  return (
    <form key={key} role="search" onSubmit={submit} className="flex flex-wrap items-end gap-3">
      {fields.map(({ name, label, options, hint }) => (
        <div key={name} className="min-w-48 flex-1 space-y-1">
          <Label htmlFor={`filter-${name}`}>{label}</Label>
          {options ? (
            <select
              id={`filter-${name}`}
              name={name}
              defaultValue={filters[name]}
              className={selectClassName}
            >
              <option value="">All</option>
              {options.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          ) : (
            <Input
              id={`filter-${name}`}
              name={name}
              defaultValue={filters[name]}
              placeholder={hint}
              autoComplete="off"
            />
          )}
        </div>
      ))}
      <Button type="submit" variant="outline">
        Search
      </Button>
    </form>
  );
}
