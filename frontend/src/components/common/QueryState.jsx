import { CircleAlert, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';

// The loading, error and empty states every page shows the same way (S11-08, UI-1-06). Loading
// and errors are announced by screen readers; an error can always be tried again.

/**
 * @param {{ children?: import('react').ReactNode, skeleton?: import('react').ReactNode }} props
 *   With `skeleton` the shapes are shown and the text is only read out.
 */
export function Loading({ children = 'Loading…', skeleton }) {
  if (skeleton) {
    return (
      <div>
        <p role="status" className="sr-only">
          {children}
        </p>
        {skeleton}
      </div>
    );
  }
  return (
    <p role="status" className="flex items-center gap-2 text-muted-foreground">
      <LoaderCircle
        aria-hidden="true"
        className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
      />
      {children}
    </p>
  );
}

/** @param {{ query: import('@tanstack/react-query').UseQueryResult, messages?: object }} props */
export function LoadError({ query, messages }) {
  return (
    <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 p-4">
      <p className="flex items-start gap-2 text-destructive">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        {errorMessage(query.error, messages)}
      </p>
      <Button
        type="button"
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

/**
 * Nothing to show: one sentence, and the next step if there is one.
 * @param {{ children: import('react').ReactNode, action?: import('react').ReactNode }} props
 */
export function EmptyState({ children, action }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed border-input/50 px-4 py-8 text-center">
      <p className="text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}
