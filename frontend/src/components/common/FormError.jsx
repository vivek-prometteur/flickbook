import { CircleAlert } from 'lucide-react';
import { Notice } from './Notice';

/** Why a whole form was refused; field errors stay at their fields (FieldError). */
export function FormError({ error }) {
  if (!error) return null;
  return (
    <Notice
      role="alert"
      Icon={CircleAlert}
      className="rounded-md border border-destructive p-3 text-sm text-destructive"
    >
      {error.message}
    </Notice>
  );
}
