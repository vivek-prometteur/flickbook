import { env } from '../../config/env.js';
import { getQueue, JobNames, QueueNames, SchedulerIds } from '../../shared/queue/queues.js';
import { processDueRefunds } from './refunds.processor.js';

/**
 * Handlers of queue `refunds` (S9-03), by job name. A run is not retried by BullMQ: attempts and
 * waits belong to each refund, in PostgreSQL, so losing Redis loses no refund.
 */
export const refundHandlers = Object.freeze({
  [JobNames.PROCESS_REFUNDS]: async (_job, { logger }) => {
    const result = await processDueRefunds();
    if (result.attempted > 0) logger.info(result, 'Refunds processed');
    return result;
  },
});

/** Creates or updates the refund Job Scheduler (upsert by id; called on every worker start). */
export async function registerRefundProcessing() {
  await getQueue(QueueNames.REFUNDS).upsertJobScheduler(
    SchedulerIds.REFUND_PROCESSING,
    { every: env.REFUND_PROCESS_EVERY_MS },
    {
      name: JobNames.PROCESS_REFUNDS,
      data: {},
      opts: { attempts: 1, removeOnComplete: { count: 100 }, removeOnFail: { count: 100 } },
    },
  );
}
