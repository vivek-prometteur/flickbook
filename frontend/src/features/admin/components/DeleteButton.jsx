import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { ADMIN_MESSAGES } from '../messages';

/**
 * Confirms, runs the delete, and shows a refusal (e.g. "has theatres") in the dialog.
 * @param {{ label: string, onDelete: () => Promise<void>, onDeleted: () => void }} props
 */
export function DeleteButton({ label, onDelete, onDeleted }) {
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: onDelete,
    onSuccess: async () => {
      await onDeleted();
      setOpen(false);
    },
    onError: () => setOpen(true), // Escape in the instant before `pending` shows: still tell why
  });

  const onOpenChange = (next) => {
    if (next) mutation.reset(); // no old refusal when it is opened again
    setOpen(next);
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      trigger={
        <Button variant="outline" size="sm">
          Delete
        </Button>
      }
      title={`Delete ${label}?`}
      confirmLabel="Yes, delete"
      pendingLabel="Deleting…"
      pending={mutation.isPending}
      error={mutation.isError ? errorMessage(mutation.error, ADMIN_MESSAGES) : null}
      onConfirm={() => mutation.mutate()}
    >
      This cannot be undone.
    </ConfirmDialog>
  );
}
