import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FieldError } from './FieldError';

/** Labelled input wired to react-hook-form's register(), with an accessible error message. */
export function FormField({ id, label, error, registration, ...inputProps }) {
  const errorId = `${id}-error`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...inputProps}
        {...registration}
      />
      <FieldError id={errorId} error={error} />
    </div>
  );
}
