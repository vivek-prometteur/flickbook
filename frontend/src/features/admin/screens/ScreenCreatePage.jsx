import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/common/FormError';
import { FormField } from '@/components/common/FormField';
import { applyServerError } from '@/lib/formErrors';
import { PageHeader } from '../components/PageHeader';
import { ADMIN_MESSAGES } from '../messages';
import { LayoutBuilder } from './LayoutBuilder';
import { emptyRow, layoutRowsSchema } from './layout';
import { createScreen } from './screensApi';

const createScreenSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100, 'At most 100 characters'),
  rows: layoutRowsSchema,
});

export function ScreenCreatePage() {
  const { theatreId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const form = useForm({
    resolver: zodResolver(createScreenSchema),
    defaultValues: { name: '', rows: [emptyRow('A'), emptyRow('B'), emptyRow('C')] },
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = async ({ name, rows }) => {
    try {
      const screen = await createScreen({ theatreId, name, rows });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'screens', theatreId] });
      navigate(`/admin/screens/${screen.id}`);
    } catch (error) {
      applyServerError(error, setError, ['name'], ADMIN_MESSAGES);
    }
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title="Add screen"
        back={{ to: `/admin/theatres/${theatreId}/screens`, name: 'Screens' }}
      />
      <FormProvider {...form}>
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          <FormError error={errors.root?.server} />
          <div className="max-w-sm">
            <FormField
              id="screen-name"
              label="Screen name"
              error={errors.name}
              registration={register('name')}
            />
          </div>
          <LayoutBuilder />
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Creating…' : 'Create screen'}
          </Button>
        </form>
      </FormProvider>
    </section>
  );
}
