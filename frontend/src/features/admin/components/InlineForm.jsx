import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/common/FormError';
import { FormField } from '@/components/common/FormField';
import { applyServerError } from '@/lib/formErrors';
import { ADMIN_MESSAGES } from '../messages';

/**
 * Small text-field form for admin create/edit (cities, theatres, screen rename).
 * @param {{ idPrefix: string, schema: import('zod').ZodObject, fields: Array<{ name: string,
 *   label: string }>, defaultValues: object, submitLabel: string,
 *   onSubmit: (values: object) => Promise<void>, onCancel?: () => void }} props
 */
export function InlineForm({
  idPrefix,
  schema,
  fields,
  defaultValues,
  submitLabel,
  onSubmit,
  onCancel,
}) {
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues });

  const submit = async (values) => {
    try {
      await onSubmit(values);
      reset(defaultValues);
    } catch (error) {
      applyServerError(
        error,
        setError,
        fields.map((field) => field.name),
        ADMIN_MESSAGES,
      );
    }
  };

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="space-y-3">
      <FormError error={errors.root?.server} />
      <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {fields.map((field) => (
          <FormField
            key={field.name}
            id={`${idPrefix}-${field.name}`}
            label={field.label}
            error={errors[field.name]}
            registration={register(field.name)}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
