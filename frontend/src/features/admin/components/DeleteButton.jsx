import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { ADMIN_MESSAGES } from '../messages';

/**
 * Confirms, runs the delete, and shows a refusal (e.g. "has theatres") as an alert.
 * @param {{ label: string, onDelete: () => Promise<void>, onDeleted: () => void }} props
 */
export function DeleteButton({ label, onDelete, onDeleted }) {
  const mutation = useMutation({
    mutationFn: onDelete,
    onSuccess: onDeleted,
    onError: (error) => window.alert(errorMessage(error, ADMIN_MESSAGES)),
  });

  const onClick = () => {
    if (window.confirm(`Delete ${label}? This cannot be undone.`)) mutation.mutate();
  };

  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={mutation.isPending}>
      Delete
    </Button>
  );
}
