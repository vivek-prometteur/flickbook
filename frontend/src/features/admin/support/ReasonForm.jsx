import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { FormError } from '@/components/common/FormError';
import { TextareaField } from '@/components/common/TextareaField';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { FormPanel } from '../components/FormPanel';
import { ADMIN_MESSAGES } from '../messages';
import { REASON_LABEL, REASON_RULES } from '../reason';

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
  const [open, setOpen] = useState(null); // null: not opened yet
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
      // Closed again: the button takes back the focus.
      <Button variant="outline" size="sm" autoFocus={open === false} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  return (
    <FormPanel danger title={label} onSubmit={handleSubmit((values) => mutation.mutate(values))}>
      <p className="text-sm">{explanation}</p>
      {children?.({ register, errors })}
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
      <div className="flex flex-wrap gap-2">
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
    </FormPanel>
  );
}
