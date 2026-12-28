import { UnrecoverableError } from 'bullmq';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { getQueue, JobNames, QueueNames, SchedulerIds } from '../../shared/queue/queues.js';
import { confirmPaidPayment } from './payments.service.js';
import { processWebhookEvent, redriveWebhookEvents } from './payments.webhooks.js';

const webhookJobDataSchema = z.object({ webhookEventId: z.uuid() });
const confirmJobDataSchema = z.object({ paymentId: z.uuid() });

/**
 * `process-webhook` processor (S7-06), queue `payment-webhooks`. The outcome is the job's return
 * value; a rerun finds the row finished (ALREADY_DONE). Database errors and lock contention are
 * thrown, so BullMQ retries with backoff; the row is marked FAILED meanwhile and the re-drive job
 * is the backstop. Malformed data fails at once without retries.
 * @param {import('bullmq').Job} job
 * @param {{ logger: import('pino').Logger }} ctx
 */
async function processWebhookJob(job, { logger }) {
  const parsed = webhookJobDataSchema.safeParse(job.data);
  if (!parsed.success) throw new UnrecoverableError('Invalid process-webhook job data');
  const result = await processWebhookEvent(parsed.data.webhookEventId);
  logger.info({ webhookEventId: parsed.data.webhookEventId, ...result }, 'Webhook processed');
  return result;
}

/**
 * `confirm-booking` processor (S8-02), queue `payment-webhooks`: scheduled by POST
 * /payments/verify, which never creates a booking itself. A rerun changes nothing; errors are
 * thrown, so BullMQ retries with backoff.
 * @param {import('bullmq').Job} job
 */
async function confirmBookingJob(job) {
  const parsed = confirmJobDataSchema.safeParse(job.data);
  if (!parsed.success) throw new UnrecoverableError('Invalid confirm-booking job data');
  return confirmPaidPayment(parsed.data.paymentId);
}

/** Handlers of queue `payment-webhooks`, by job name (registered in workerServer.js). */
export const paymentWebhookHandlers = Object.freeze({
  [JobNames.PROCESS_WEBHOOK]: processWebhookJob,
  [JobNames.CONFIRM_BOOKING]: confirmBookingJob,
});

/**
 * `redrive-webhooks` processor (S7-06), queue `maintenance`, from the Job Scheduler below. Not
 * retried: the next run does the same work.
 * @param {import('bullmq').Job} _job
 * @param {{ logger: import('pino').Logger }} ctx
 */
async function redriveWebhooksJob(_job, { logger }) {
  const result = await redriveWebhookEvents();
  if (result.found > 0) logger.info(result, 'Webhook re-drive ran');
  return result;
}

/** Handlers of queue `maintenance` owned by payments, by job name. */
export const paymentMaintenanceHandlers = Object.freeze({
  [JobNames.REDRIVE_WEBHOOKS]: redriveWebhooksJob,
});

/** Creates or updates the re-drive Job Scheduler (upsert by id; called on every worker start). */
export async function registerWebhookRedrive() {
  await getQueue(QueueNames.MAINTENANCE).upsertJobScheduler(
    SchedulerIds.WEBHOOK_REDRIVE,
    { every: env.WEBHOOK_REDRIVE_EVERY_MS },
    {
      name: JobNames.REDRIVE_WEBHOOKS,
      data: {},
      opts: { attempts: 1, removeOnComplete: { count: 100 } },
    },
  );
}
