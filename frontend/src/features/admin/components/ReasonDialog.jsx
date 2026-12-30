import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { FormError } from '@/components/common/FormError';
import { TextareaField } from '@/components/common/TextareaField';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { errorMessage } from '@/lib/formErrors';
import { ADMIN_MESSAGES } from '../messages';
import { REASON_LABEL, REASON_RULES } from '../reason';

/**
 * A small button that asks for a reason in a dialog, for a change that is written to the audit
 * log. Stays open while the work runs and when it fails, with the cause.
 * @param {{ label: string, title: string, children: import('react').ReactNode,
 *   onSubmit: (reason: string) => Promise<unknown> }} props children: what will happen
 */
export function ReasonDialog({ label, title, children, onSubmit }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({ defaultValues: { reason: '' } });
  const mutation = useMutation({
    mutationFn: ({ reason }) => onSubmit(reason.trim()),
    onSuccess: () => setOpen(false),
    onError: () => setOpen(true), // Escape in the instant before `pending` shows: still tell why
  });

  const onOpenChange = (next) => {
    if (mutation.isPending) return;
    if (next) {
      reset();
      mutation.reset();
    }
    setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          noValidate
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
          className="space-y-4"
        >
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
          <TextareaField
            id={`${id}-reason`}
            label={REASON_LABEL}
            maxLength={500}
            error={errors.reason}
            registration={register('reason', REASON_RULES)}
          />
          <FormError
            error={mutation.isError && { message: errorMessage(mutation.error, ADMIN_MESSAGES) }}
          />
          <DialogFooter>
            <DialogCancel asChild>
              <Button type="button" variant="outline" disabled={mutation.isPending}>
                Cancel
              </Button>
            </DialogCancel>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving…' : label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
