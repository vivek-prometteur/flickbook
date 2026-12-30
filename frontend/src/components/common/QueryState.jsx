import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';

// The loading and error states every page shows the same way (S11-08). Both are announced by
// screen readers; an error can always be tried again.

export function Loading({ children = 'Loading…' }) {
  return <p role="status">{children}</p>;
}

/** @param {{ query: import('@tanstack/react-query').UseQueryResult, messages?: object }} props */
export function LoadError({ query, messages }) {
  return (
    <div role="alert" className="space-y-2">
      <p className="text-destructive">{errorMessage(query.error, messages)}</p>
      <Button
        variant="outline"
        size="sm"
        disabled={query.isFetching}
        onClick={() => query.refetch()}
      >
        Try again
      </Button>
    </div>
  );
}
