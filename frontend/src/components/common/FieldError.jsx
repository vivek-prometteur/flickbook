import { CircleAlert } from 'lucide-react';

/** The message under a field; link it to the field with aria-describedby={id}. */
export function FieldError({ id, error }) {
  if (!error) return null;
  return (
    <p id={id} className="flex items-start gap-1.5 text-sm text-destructive">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {error.message}
    </p>
  );
}
