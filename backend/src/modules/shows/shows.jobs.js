import { env } from '../../config/env.js';
import { getQueue, JobNames, QueueNames, SchedulerIds } from '../../shared/queue/queues.js';
import { completeEndedShows } from './shows.service.js';

/**
 * `complete-ended-shows` processor (S6-05), run on queue `maintenance` by the Job Scheduler
 * below. Errors are thrown, so the run shows in the failed-job view; it is not retried, because
 * the next run (SHOW_LIFECYCLE_EVERY_MS later) does the same work.
 * @param {import('bullmq').Job} _job
 * @param {{ logger: import('pino').Logger }} ctx
 */
async function completeEndedShowsJob(_job, { logger }) {
  const result = await completeEndedShows();
  // Quiet when there was nothing to do.
  if (result.completed > 0) logger.info(result, 'Ended shows marked COMPLETED');
  return result;
}

/** Handlers of queue `maintenance` owned by shows, by job name. */
export const showMaintenanceHandlers = Object.freeze({
  [JobNames.COMPLETE_ENDED_SHOWS]: completeEndedShowsJob,
});

/**
 * Creates or updates the show lifecycle Job Scheduler (S6-05; BullMQ, no node-cron). Called on
 * every worker start; the upsert is keyed by SchedulerIds.SHOW_LIFECYCLE, so restarts and
 * several workers keep exactly one schedule.
 */
export async function registerShowLifecycle() {
  await getQueue(QueueNames.MAINTENANCE).upsertJobScheduler(
    SchedulerIds.SHOW_LIFECYCLE,
    { every: env.SHOW_LIFECYCLE_EVERY_MS },
    {
      name: JobNames.COMPLETE_ENDED_SHOWS,
      data: {},
      opts: { attempts: 1, removeOnComplete: { count: 100 } },
    },
  );
}
