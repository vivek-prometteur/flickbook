import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/common/FormError';
import { FormField } from '@/components/common/FormField';
import { SelectField } from '@/components/common/SelectField';
import { TextareaField } from '@/components/common/TextareaField';
import { applyServerError } from '@/lib/formErrors';
import { CERTIFICATIONS, LANGUAGES } from '@/lib/catalogue';
import { ADMIN_MESSAGES } from '../messages';
import { movieFormSchema } from './movieSchema';

const FIELDS = Object.keys(movieFormSchema.shape);

/**
 * Create/edit form. onSubmit gets the parsed values and may throw an axios error, which is shown
 * on the form.
 * @param {{ defaultValues: object, submitLabel: string, onSubmit: (values: object) => Promise<void> }} props
 */
export function MovieForm({ defaultValues, submitLabel, onSubmit }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(movieFormSchema), defaultValues });

  const submit = async (values) => {
    try {
      await onSubmit(values);
    } catch (error) {
      applyServerError(error, setError, FIELDS, ADMIN_MESSAGES);
    }
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit(submit)}
      className="max-w-2xl space-y-4 rounded-lg border bg-card p-4 md:p-6"
    >
      <FormError error={errors.root?.server} />
      <FormField id="title" label="Title" error={errors.title} registration={register('title')} />
      <TextareaField
        id="description"
        label="Description (optional)"
        error={errors.description}
        registration={register('description')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          id="language"
          label="Language"
          options={LANGUAGES}
          error={errors.language}
          registration={register('language')}
        />
        <SelectField
          id="certification"
          label="Certificate"
          options={CERTIFICATIONS.map((value) => ({ value, label: value }))}
          error={errors.certification}
          registration={register('certification')}
        />
        <FormField
          id="durationMinutes"
          label="Duration (minutes)"
          type="number"
          min={1}
          max={600}
          error={errors.durationMinutes}
          registration={register('durationMinutes')}
        />
        <FormField
          id="releaseDate"
          label="Release date"
          type="date"
          error={errors.releaseDate}
          registration={register('releaseDate')}
        />
      </div>
      <FormField
        id="posterUrl"
        label="Poster URL (optional, https)"
        type="url"
        error={errors.posterUrl}
        registration={register('posterUrl')}
      />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : submitLabel}
      </Button>
    </form>
  );
}
