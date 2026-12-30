import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/common/FormError';
import { FormField } from '@/components/common/FormField';
import { LoadError, Loading } from '@/components/common/QueryState';
import { applyServerError } from '@/lib/formErrors';
import { InlineForm } from '../components/InlineForm';
import { PageHeader } from '../components/PageHeader';
import { ADMIN_MESSAGES } from '../messages';
import { ScreenShows } from '../shows/ScreenShows';
import { LayoutBuilder } from './LayoutBuilder';
import { layoutRowsSchema, seatsToRows } from './layout';
import { getScreen, renameScreen, replaceLayout } from './screensApi';
import { SeatMap } from './SeatMap';

const renameSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100, 'At most 100 characters'),
});

const replaceLayoutSchema = z.object({
  rows: layoutRowsSchema,
  reason: z.string().trim().min(3, 'At least 3 characters').max(500, 'At most 500 characters'),
});

/** Starts from the current layout; saving creates the next layout version. */
function ReplaceLayoutForm({ screen, onDone, onCancel }) {
  const form = useForm({
    resolver: zodResolver(replaceLayoutSchema),
    defaultValues: { rows: seatsToRows(screen.seats), reason: '' },
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = async (values) => {
    try {
      await replaceLayout(screen.id, values);
      await onDone();
    } catch (error) {
      applyServerError(error, setError, ['reason'], ADMIN_MESSAGES);
    }
  };

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <FormError error={errors.root?.server} />
        <LayoutBuilder />
        <div className="max-w-xl">
          <FormField
            id="layout-reason"
            label="Reason for the change (kept in the audit log)"
            error={errors.reason}
            registration={register('reason')}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : `Save as layout v${screen.layoutVersion + 1}`}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

export function ScreenDetailPage() {
  const { screenId } = useParams();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState('view'); // 'view' | 'rename' | 'layout'
  const query = useQuery({
    queryKey: ['admin', 'screen', screenId],
    queryFn: () => getScreen(screenId),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'screen', screenId] });
    if (query.data) {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'screens', query.data.theatreId] });
    }
    setMode('view');
  };

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError query={query} messages={ADMIN_MESSAGES} />;
  const screen = query.data;

  return (
    <section className="space-y-6">
      <PageHeader
        title={screen.name}
        note={`Layout v${screen.layoutVersion} · ${screen.capacity} seats for sale`}
        back={{ to: `/admin/theatres/${screen.theatreId}/screens`, name: 'Screens' }}
      >
        {mode === 'view' && (
          <>
            <Button variant="outline" onClick={() => setMode('rename')}>
              Rename
            </Button>
            <Button variant="outline" onClick={() => setMode('layout')}>
              Change layout
            </Button>
          </>
        )}
      </PageHeader>

      {mode === 'rename' && (
        <InlineForm
          idPrefix="rename-screen"
          schema={renameSchema}
          fields={[{ name: 'name', label: 'Screen name' }]}
          defaultValues={{ name: screen.name }}
          submitLabel="Save name"
          onCancel={() => setMode('view')}
          onSubmit={async ({ name }) => {
            await renameScreen(screen.id, name);
            await refresh();
          }}
        />
      )}

      {mode === 'layout' ? (
        <ReplaceLayoutForm screen={screen} onDone={refresh} onCancel={() => setMode('view')} />
      ) : (
        <SeatMap seats={screen.seats} />
      )}

      {mode === 'view' && <ScreenShows screen={screen} />}
    </section>
  );
}
