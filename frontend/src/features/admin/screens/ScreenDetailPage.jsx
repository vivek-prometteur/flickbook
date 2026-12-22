import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/common/FormField';
import { applyServerError, errorMessage } from '@/lib/formErrors';
import { InlineForm } from '../components/InlineForm';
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
        {errors.root?.server && (
          <p role="alert" className="text-sm text-destructive">
            {errors.root.server.message}
          </p>
        )}
        <LayoutBuilder />
        <div className="max-w-xl">
          <FormField
            id="layout-reason"
            label="Reason for the change (kept in the audit log)"
            error={errors.reason}
            registration={register('reason')}
          />
        </div>
        <div className="flex gap-2">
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

  if (query.isPending) return <p>Loading…</p>;
  if (query.isError) {
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(query.error, ADMIN_MESSAGES)}
      </p>
    );
  }
  const screen = query.data;

  return (
    <section className="space-y-6">
      <Link to={`/admin/theatres/${screen.theatreId}/screens`} className="text-sm underline">
        ← Screens
      </Link>

      {mode === 'rename' ? (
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
      ) : (
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold tracking-tight">
            {screen.name}
            <span className="ml-3 text-base font-normal text-muted-foreground">
              layout v{screen.layoutVersion} · {screen.capacity} sellable seats
            </span>
          </h1>
          {mode === 'view' && (
            <span className="space-x-2">
              <Button variant="outline" onClick={() => setMode('rename')}>
                Rename
              </Button>
              <Button onClick={() => setMode('layout')}>Change layout</Button>
            </span>
          )}
        </div>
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
