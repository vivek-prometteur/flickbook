import { env } from '../../config/env.js';
import { getQueue, JobNames, QueueNames, SchedulerIds } from '../../shared/queue/queues.js';
import { publishDueEvents } from './outbox.publisher.js';

/**
 * Handlers of queue `outbox` (S8-05). The worker passes in who listens to which event type, so
 * the outbox module knows none of its consumers. A run is not retried: the next one, a moment
 * later, does the same work.
 * @param {Parameters<typeof publishDueEvents>[0]} subscribers
 */
export function createOutboxHandlers(subscribers) {
  return Object.freeze({
    [JobNames.PUBLISH_OUTBOX]: async (_job, { logger }) => {
      const result = await publishDueEvents(subscribers);
      // Quiet when there was nothing to do: this runs every few seconds.
      if (result.published + result.failed > 0) logger.info(result, 'Outbox events published');
      return result;
    },
  });
}

/**
 * Creates or updates the publisher's Job Scheduler (upsert by id; called on every worker start).
 * Few finished runs are kept: at this pace they would otherwise pile up in Redis.
 */
export async function registerOutboxPublisher() {
  await getQueue(QueueNames.OUTBOX).upsertJobScheduler(
    SchedulerIds.OUTBOX_PUBLISHER,
    { every: env.OUTBOX_PUBLISH_EVERY_MS },
    {
      name: JobNames.PUBLISH_OUTBOX,
      data: {},
      opts: { attempts: 1, removeOnComplete: { count: 20 }, removeOnFail: { count: 100 } },
    },
  );
}
