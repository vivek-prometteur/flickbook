import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

// Same look as the shadcn Input; a native <select> keeps the minimal UI simple (no new deps).
export const selectClassName =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm';

/**
 * Labelled native select wired to react-hook-form's register().
 * @param {{ id: string, label: string, options: Array<{ value: string, label: string }>,
 *   error?: { message?: string }, registration: object, className?: string }} props
 */
export function SelectField({ id, label, options, error, registration, className, ...rest }) {
  const errorId = `${id}-error`;
  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className={selectClassName}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...rest}
        {...registration}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && (
        <p id={errorId} className="text-sm text-destructive">
          {error.message}
        </p>
      )}
    </div>
  );
}
