import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { FieldError } from './FieldError';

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
      <Select
        id={id}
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
      </Select>
      <FieldError id={errorId} error={error} />
    </div>
  );
}
