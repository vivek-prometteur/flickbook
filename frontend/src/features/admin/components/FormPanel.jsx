import { TriangleAlert } from 'lucide-react';
import { useId } from 'react';
import { cn } from '@/lib/utils';

const focusOnce = (heading) => heading?.focus();

/**
 * A form that opens in the page in place of the button that asked for it. Its heading takes the
 * focus, so that a screen reader starts at the top.
 * @param {{ title: string, danger?: boolean, onSubmit: Function,
 *   children: import('react').ReactNode }} props danger: it cannot be undone
 */
export function FormPanel({ title, danger, onSubmit, children }) {
  const titleId = useId();
  return (
    <form
      noValidate
      aria-labelledby={titleId}
      onSubmit={onSubmit}
      className={cn(
        'max-w-xl space-y-4 rounded-lg border bg-card p-4',
        danger && 'border-destructive',
      )}
    >
      <h2
        id={titleId}
        ref={focusOnce}
        tabIndex={-1}
        className="flex items-center gap-2 font-semibold outline-none"
      >
        {danger && (
          <TriangleAlert aria-hidden="true" className="size-5 shrink-0 text-destructive" />
        )}
        {title}
      </h2>
      {children}
    </form>
  );
}
