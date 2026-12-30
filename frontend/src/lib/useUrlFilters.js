import { useSearchParams } from 'react-router';

/**
 * Filters and page of a list, kept in the URL so that a reload, the back button or a shared link
 * shows the same list. Changing a filter goes back to page 1.
 * @param {string[]} names filter names, also their query parameters
 * @returns {[Record<string, string> & { page: number }, (changes: object) => void]}
 */
export function useUrlFilters(names) {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = Object.fromEntries(names.map((name) => [name, searchParams.get(name) ?? '']));
  const page = Math.min(1000, Math.max(1, Math.trunc(Number(searchParams.get('page'))) || 1));
  const update = (changes) => {
    const next = { ...filters, page: 1, ...changes };
    const query = Object.entries(next).filter(([, value]) => value && value !== 1);
    setSearchParams(Object.fromEntries(query.map(([name, value]) => [name, String(value)])));
  };
  return [{ ...filters, page }, update];
}
