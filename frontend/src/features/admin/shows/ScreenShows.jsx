import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/common/FormField';
import { SelectField } from '@/components/common/SelectField';
import { applyServerError, errorMessage } from '@/lib/formErrors';
import { formatPaise, localDate, localTime } from '@/features/shows/format';
import { listMovies } from '../movies/moviesApi';
import { ADMIN_MESSAGES } from '../messages';
import {
  cancelShowSchema,
  createShowSchema,
  rescheduleShowSchema,
  rupeesToPaise,
} from './showSchemas';
import { cancelShow, createShow, listScreenShows, rescheduleShow } from './showsApi';

function FormError({ errors }) {
  if (!errors.root?.server) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {errors.root.server.message}
    </p>
  );
}

/** Schedule a show on this screen: movie, theatre-local start, a price per sold category. */
function ScheduleShowForm({ screenId, categories, onDone, onCancel }) {
  const movies = useQuery({
    queryKey: ['admin', 'movies', 'for-scheduling'],
    queryFn: () => listMovies({ pageSize: 50 }),
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(createShowSchema(categories)),
    defaultValues: {
      movieId: '',
      localStart: '',
      prices: Object.fromEntries(categories.map((category) => [category, ''])),
    },
  });

  const onSubmit = async (values) => {
    try {
      await createShow({
        movieId: values.movieId,
        screenId,
        localStart: values.localStart,
        prices: Object.fromEntries(
          Object.entries(values.prices).map(([category, value]) => [
            category,
            rupeesToPaise(value),
          ]),
        ),
      });
      await onDone();
    } catch (error) {
      const priceFields = categories.map((category) => `prices.${category}`);
      applyServerError(error, setError, ['movieId', 'localStart', ...priceFields], ADMIN_MESSAGES);
    }
  };

  const movieOptions = [
    { value: '', label: movies.isPending ? 'Loading movies…' : 'Pick a movie' },
    ...(movies.data?.movies ?? [])
      .filter((movie) => !movie.archivedAt)
      .map((movie) => ({
        value: movie.id,
        label: `${movie.title} (${movie.language}, ${movie.durationMinutes} min, from ${movie.releaseDate})`,
      })),
  ];

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="max-w-xl space-y-4 rounded-md border p-4"
    >
      <h3 className="font-semibold">Schedule a show</h3>
      <FormError errors={errors} />
      {movies.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(movies.error, ADMIN_MESSAGES)}
        </p>
      )}
      <SelectField
        id="show-movie"
        label="Movie (newest 50, not archived)"
        options={movieOptions}
        error={errors.movieId}
        registration={register('movieId')}
      />
      <FormField
        id="show-start"
        type="datetime-local"
        label="Start (theatre's local time)"
        error={errors.localStart}
        registration={register('localStart')}
      />
      {categories.map((category) => (
        <FormField
          key={category}
          id={`show-price-${category}`}
          inputMode="decimal"
          label={`${category} price (₹)`}
          error={errors.prices?.[category]}
          registration={register(`prices.${category}`)}
        />
      ))}
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Scheduling…' : 'Schedule'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** New start + reason; sends the version the admin saw, so a stale page gets a 409. */
function RescheduleForm({ show, onDone, onCancel }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(rescheduleShowSchema),
    defaultValues: { localStart: show.localStart, reason: '' },
  });

  const onSubmit = async (values) => {
    try {
      await rescheduleShow(show.id, { version: show.version, ...values });
      await onDone();
    } catch (error) {
      applyServerError(error, setError, ['localStart', 'reason'], ADMIN_MESSAGES);
    }
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="max-w-xl space-y-4 py-2">
      <FormError errors={errors} />
      <FormField
        id={`reschedule-start-${show.id}`}
        type="datetime-local"
        label="New start (theatre's local time)"
        error={errors.localStart}
        registration={register('localStart')}
      />
      <FormField
        id={`reschedule-reason-${show.id}`}
        label="Reason (kept in the audit log)"
        error={errors.reason}
        registration={register('reason')}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Reschedule'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Reason + confirmation (S9-05). Final; the server refunds every booking in full. */
function CancelShowForm({ show, onDone, onClose }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(cancelShowSchema), defaultValues: { reason: '' } });

  const onSubmit = async (values) => {
    try {
      await cancelShow(show.id, { version: show.version, ...values });
      await onDone();
    } catch (error) {
      applyServerError(error, setError, ['reason'], ADMIN_MESSAGES);
    }
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="max-w-xl space-y-4 py-2">
      <FormError errors={errors} />
      <p className="text-sm">
        This cannot be undone. All holds end and every booking is cancelled and refunded in full,
        including the convenience fee.
      </p>
      <FormField
        id={`cancel-reason-${show.id}`}
        label="Reason (kept in the audit log)"
        error={errors.reason}
        registration={register('reason')}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={isSubmitting}>
          {isSubmitting ? 'Cancelling…' : 'Yes, cancel this show'}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Keep show
        </Button>
      </div>
    </form>
  );
}

function showLabel(show) {
  const prices = Object.entries(show.prices)
    .map(([category, paise]) => `${category} ${formatPaise(paise)}`)
    .join(', ');
  return {
    when: `${localDate(show.localStart)}, ${localTime(show.localStart)}–${localTime(show.localEnd)}`,
    prices,
  };
}

/**
 * Shows section of the admin screen page (S4-12): the screen's shows that have not ended, a
 * schedule form and a reschedule form per show. Times are on the theatre's clock, as the API
 * sends them.
 * @param {{ screen: { id: string, seats: Array<{ category: string, isDisabled: boolean }> } }} props
 */
export function ScreenShows({ screen }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(null); // null | 'new' | show id
  const [cancelling, setCancelling] = useState(null); // null | show id
  const queryKey = ['admin', 'shows', screen.id];
  const shows = useQuery({ queryKey, queryFn: () => listScreenShows(screen.id) });
  const categories = [
    ...new Set(screen.seats.filter((seat) => !seat.isDisabled).map((seat) => seat.category)),
  ];

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey });
    setEditing(null);
    setCancelling(null);
  };
  const idle = editing === null && cancelling === null;

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">
          Shows
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            not ended yet{shows.data?.[0] ? `, times in ${shows.data[0].timezone}` : ''}
          </span>
        </h2>
        {idle && (
          <Button onClick={() => setEditing('new')} disabled={categories.length === 0}>
            Schedule a show
          </Button>
        )}
      </div>

      {editing === 'new' && (
        <ScheduleShowForm
          screenId={screen.id}
          categories={categories}
          onDone={refresh}
          onCancel={() => setEditing(null)}
        />
      )}

      {shows.isPending && <p>Loading shows…</p>}
      {shows.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(shows.error, ADMIN_MESSAGES)}
        </p>
      )}
      {shows.data?.length === 0 && (
        <p className="text-muted-foreground">No upcoming shows on this screen.</p>
      )}
      {shows.data && shows.data.length > 0 && (
        <ul className="divide-y rounded-md border">
          {shows.data.map((show) => {
            const { when, prices } = showLabel(show);
            return (
              <li key={show.id} className="space-y-1 p-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium">
                      {when} · {show.movieTitle}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {show.status}
                      {show.status === 'SCHEDULED' &&
                        (show.bookable ? ' · booking open' : ' · booking closed')}
                      {' · '}
                      {prices} · v{show.version}
                    </p>
                  </div>
                  {idle && show.status === 'SCHEDULED' && (
                    <div className="flex gap-2">
                      {show.bookable && (
                        <Button variant="outline" onClick={() => setEditing(show.id)}>
                          Reschedule
                        </Button>
                      )}
                      {/* Refused by the server once the show has started. */}
                      <Button variant="outline" onClick={() => setCancelling(show.id)}>
                        Cancel show
                      </Button>
                    </div>
                  )}
                </div>
                {cancelling === show.id && (
                  <CancelShowForm
                    show={show}
                    onDone={refresh}
                    onClose={() => setCancelling(null)}
                  />
                )}
                {editing === show.id && (
                  <RescheduleForm show={show} onDone={refresh} onCancel={() => setEditing(null)} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
