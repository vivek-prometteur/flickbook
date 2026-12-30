import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { TextareaField } from '@/components/common/TextareaField';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { ADMIN_MESSAGES } from '../messages';

/**
 * An override (S11-06): a button that opens a form, because every override needs a reason. The
 * reason is kept in the audit log.
 * @param {{ label: string, explanation: import('react').ReactNode, submitLabel: string,
 *   onSubmit: (values: { reason: string }) => Promise<void>,
 *   children?: (form: { register: Function, errors: object }) => import('react').ReactNode }} props
 *   children: extra fields of this override
 */
export function ReasonForm({ label, explanation, submitLabel, onSubmit, children }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ defaultValues: { reason: '' } });
  const mutation = useMutation({
    mutationFn: onSubmit,
    retry: false,
    // Also after a refusal: the page may show an old state.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin'] }),
    onSuccess: () => setOpen(false),
  });

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  return (
    <form
      noValidate
      aria-label={label}
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
      className="max-w-xl space-y-3 rounded border p-3"
    >
      <p className="text-sm">{explanation}</p>
      {children?.({ register, errors })}
      <TextareaField
        id={`${id}-reason`}
        label="Reason (kept in the audit log; no personal details)"
        maxLength={500}
        error={errors.reason}
        registration={register('reason', {
          validate: (value) => value.trim().length >= 3 || 'Give a reason (at least 3 characters)',
        })}
      />
      {mutation.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(mutation.error, ADMIN_MESSAGES)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" size="sm" disabled={mutation.isPending}>
          {mutation.isPending ? 'Working…' : submitLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={mutation.isPending}
          onClick={() => setOpen(false)}
        >
          Back
        </Button>
      </div>
    </form>
  );
}
