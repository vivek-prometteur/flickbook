import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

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
      {error && (
        <p id={errorId} className="text-sm text-destructive">
          {error.message}
        </p>
      )}
    </div>
  );
}
