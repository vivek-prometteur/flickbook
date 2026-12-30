import { env } from '../../config/env.js';
import { getQueue, JobNames, QueueNames, SchedulerIds } from '../../shared/queue/queues.js';
import { sendDueNotifications } from './notifications.sender.js';
import { purgeOldNotifications } from './notifications.service.js';

/**
 * Handler of queue `notifications` (S10-04). A run is not retried by BullMQ: attempts and waits
 * belong to each notification, in PostgreSQL.
 */
export const notificationHandlers = Object.freeze({
  [JobNames.SEND_NOTIFICATIONS]: async (_job, { logger }) => {
    const result = await sendDueNotifications();
    // Quiet when there was nothing to do: this runs every few seconds.
    if (result.sent + result.skipped + result.failed > 0) logger.info(result, 'Emails processed');
    return result;
  },
});

/** Creates or updates the Job Scheduler (upsert by id; called on every worker start). */
export async function registerNotificationSending() {
  await getQueue(QueueNames.NOTIFICATIONS).upsertJobScheduler(
    SchedulerIds.NOTIFICATION_SENDING,
    { every: env.NOTIFICATION_SEND_EVERY_MS },
    {
      name: JobNames.SEND_NOTIFICATIONS,
      data: {},
      opts: { attempts: 1, removeOnComplete: { count: 20 }, removeOnFail: { count: 100 } },
    },
  );
}

/** Handlers of queue `maintenance` owned by notifications, by job name (S12-08). */
export const notificationMaintenanceHandlers = Object.freeze({
  [JobNames.PURGE_NOTIFICATIONS]: async (_job, { logger }) => {
    const result = await purgeOldNotifications();
    if (result.deleted > 0) logger.info(result, 'Old notifications deleted');
    return result;
  },
});

/** Creates or updates the cleanup Job Scheduler (upsert by id; called on every worker start). */
export async function registerNotificationPurge() {
  await getQueue(QueueNames.MAINTENANCE).upsertJobScheduler(
    SchedulerIds.NOTIFICATION_PURGE,
    { every: env.CLEANUP_EVERY_MS },
    {
      name: JobNames.PURGE_NOTIFICATIONS,
      data: {},
      opts: { attempts: 1, removeOnComplete: { count: 100 } },
    },
  );
}
