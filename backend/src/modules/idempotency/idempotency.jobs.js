import { env } from '../../config/env.js';
import { getQueue, JobNames, QueueNames, SchedulerIds } from '../../shared/queue/queues.js';
import { purgeExpiredKeys } from './idempotency.service.js';

/** Handlers of queue `maintenance` owned by idempotency, by job name (S12-08). */
export const idempotencyMaintenanceHandlers = Object.freeze({
  [JobNames.PURGE_IDEMPOTENCY_KEYS]: async (_job, { logger }) => {
    const result = await purgeExpiredKeys();
    if (result.deleted > 0) logger.info(result, 'Expired idempotency keys deleted');
    return result;
  },
});

/** Creates or updates the Job Scheduler (upsert by id; called on every worker start). */
export async function registerIdempotencyPurge() {
  await getQueue(QueueNames.MAINTENANCE).upsertJobScheduler(
    SchedulerIds.IDEMPOTENCY_PURGE,
    { every: env.CLEANUP_EVERY_MS },
    {
      name: JobNames.PURGE_IDEMPOTENCY_KEYS,
      data: {},
      opts: { attempts: 1, removeOnComplete: { count: 100 } },
    },
  );
}
