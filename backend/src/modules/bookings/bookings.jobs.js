import { env } from '../../config/env.js';
import { getQueue, JobNames, QueueNames, SchedulerIds } from '../../shared/queue/queues.js';
import { settleCancelledShows } from './showCancellation.js';

/**
 * `settle-cancelled-shows` processor (S9-05), run on queue `maintenance` by the Job Scheduler
 * below. A run with failures is reported as failed, so it shows on the admin failed-jobs page;
 * what it did finish stays done and the next run tries the rest again.
 * @param {import('bullmq').Job} _job
 * @param {{ logger: import('pino').Logger }} ctx
 */
async function settleCancelledShowsJob(_job, { logger }) {
  const result = await settleCancelledShows();
  if (result.holdsReleased + result.bookingsCancelled > 0) {
    logger.info(result, 'Cancelled shows settled');
  }
  if (result.errors > 0) {
    throw new Error(
      `Cancelled shows: ${result.errors} failure(s), tried again next run (see logs)`,
    );
  }
  return result;
}

/** Handlers of queue `maintenance` owned by bookings, by job name. */
export const bookingMaintenanceHandlers = Object.freeze({
  [JobNames.SETTLE_CANCELLED_SHOWS]: settleCancelledShowsJob,
});

/** Creates or updates the Job Scheduler (upsert by id; called on every worker start). */
export async function registerShowCancellation() {
  await getQueue(QueueNames.MAINTENANCE).upsertJobScheduler(
    SchedulerIds.SHOW_CANCELLATION,
    { every: env.SHOW_CANCELLATION_EVERY_MS },
    {
      name: JobNames.SETTLE_CANCELLED_SHOWS,
      data: {},
      opts: { attempts: 1, removeOnComplete: { count: 100 }, removeOnFail: { count: 100 } },
    },
  );
}
