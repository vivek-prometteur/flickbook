import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FieldError } from './FieldError';

/** Labelled textarea wired to react-hook-form's register(). */
export function TextareaField({ id, label, error, registration, ...rest }) {
  const errorId = `${id}-error`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        rows={4}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...rest}
        {...registration}
      />
      <FieldError id={errorId} error={error} />
    </div>
  );
}
