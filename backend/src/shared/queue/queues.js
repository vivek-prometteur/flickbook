import { Queue } from 'bullmq';
import { env } from '../../config/env.js';

/**
 * BullMQ queues (R6, R14). They live on the queue Redis (REDIS_QUEUE_URL, `noeviction`, R19),
 * never on the cache Redis. PostgreSQL stays the source of truth: a lost job may delay work
 * (the S6-04 sweeper catches it up) but must never allow a double booking.
 *
 * One BullMQ Worker per queue; inside a queue, `job.name` picks the handler (workers.js).
 */
export const QueueNames = Object.freeze({
  // One delayed job per reservation, fired at expires_at (S6-02, S6-03).
  RESERVATION_EXPIRY: 'reservation-expiry',
  // Repeating housekeeping from Job Schedulers: expiry sweeper (S6-04), show lifecycle (S6-05).
  MAINTENANCE: 'maintenance',
  // One job per stored Razorpay webhook (S7-06), and booking confirmations of verified payments
  // (S8-02); the data is a row id only.
  PAYMENT_WEBHOOKS: 'payment-webhooks',
  // The outbox publisher's runs (S8-05). Its own queue: it runs every few seconds and keeps few
  // finished jobs, which would push the maintenance jobs' history out.
  OUTBOX: 'outbox',
  // The refund worker's runs (S9-03). Its own queue: gateway calls can be slow, and many refunds
  // at once (a cancelled show) must not hold up the maintenance jobs.
  REFUNDS: 'refunds',
  // The notification sender's runs (S10-04). Its own queue: a slow mail server holds up nothing
  // else.
  NOTIFICATIONS: 'notifications',
});

// Job names inside the queues; the worker picks the handler by name (workers.js).
export const JobNames = Object.freeze({
  // RESERVATION_EXPIRY: { reservationId }, jobId reservationExpiryJobId(id), due at expires_at.
  EXPIRE_RESERVATION: 'expire-reservation',
  // MAINTENANCE: no data, from the Job Scheduler SchedulerIds.RESERVATION_SWEEPER (S6-04).
  SWEEP_EXPIRED_RESERVATIONS: 'sweep-expired-reservations',
  // MAINTENANCE: no data, from the Job Scheduler SchedulerIds.SHOW_LIFECYCLE (S6-05).
  COMPLETE_ENDED_SHOWS: 'complete-ended-shows',
  // PAYMENT_WEBHOOKS: { webhookEventId }, jobId webhookJobId(id) (S7-06).
  PROCESS_WEBHOOK: 'process-webhook',
  // MAINTENANCE: no data, from the Job Scheduler SchedulerIds.SHOW_CANCELLATION (S9-05).
  SETTLE_CANCELLED_SHOWS: 'settle-cancelled-shows',
  // PAYMENT_WEBHOOKS: { paymentId }, jobId bookingConfirmationJobId(id) (S8-02).
  CONFIRM_BOOKING: 'confirm-booking',
  // MAINTENANCE: no data, from the Job Scheduler SchedulerIds.WEBHOOK_REDRIVE (S7-06).
  REDRIVE_WEBHOOKS: 'redrive-webhooks',
  // MAINTENANCE: no data, from the Job Scheduler SchedulerIds.PAYMENT_RECONCILIATION (S8-06).
  RECONCILE_PAYMENTS: 'reconcile-payments',
  // OUTBOX: no data, from the Job Scheduler SchedulerIds.OUTBOX_PUBLISHER (S8-05).
  PUBLISH_OUTBOX: 'publish-outbox',
  // REFUNDS: no data, from the Job Scheduler SchedulerIds.REFUND_PROCESSING (S9-03).
  PROCESS_REFUNDS: 'process-refunds',
  // REFUNDS: no data, from the Job Scheduler SchedulerIds.REFUND_RECONCILIATION (S9-04).
  RECONCILE_REFUNDS: 'reconcile-refunds',
  // NOTIFICATIONS: no data, from the Job Scheduler SchedulerIds.NOTIFICATION_SENDING (S10-04).
  SEND_NOTIFICATIONS: 'send-notifications',
  // MAINTENANCE: no data, from the Job Schedulers SchedulerIds.IDEMPOTENCY_PURGE and
  // SchedulerIds.NOTIFICATION_PURGE (S12-08).
  PURGE_IDEMPOTENCY_KEYS: 'purge-idempotency-keys',
  PURGE_NOTIFICATIONS: 'purge-notifications',
});

// Job Scheduler ids (BullMQ upserts by id, so registering again on every worker start keeps one).
export const SchedulerIds = Object.freeze({
  RESERVATION_SWEEPER: 'reservation-sweeper',
  SHOW_LIFECYCLE: 'show-lifecycle',
  SHOW_CANCELLATION: 'show-cancellation',
  WEBHOOK_REDRIVE: 'webhook-redrive',
  PAYMENT_RECONCILIATION: 'payment-reconciliation',
  OUTBOX_PUBLISHER: 'outbox-publisher',
  REFUND_PROCESSING: 'refund-processing',
  REFUND_RECONCILIATION: 'refund-reconciliation',
  NOTIFICATION_SENDING: 'notification-sending',
  IDEMPOTENCY_PURGE: 'idempotency-purge',
  NOTIFICATION_PURGE: 'notification-purge',
});

/** One processing job per stored webhook (S7-06); a second add with the same id is ignored. */
export function webhookJobId(webhookEventId) {
  return `webhook-${webhookEventId}`;
}

/** One confirmation job per payment (S8-02); a second add with the same id is ignored. */
export function bookingConfirmationJobId(paymentId) {
  return `confirm-booking-${paymentId}`;
}

/**
 * One expiry job per reservation (S6-02). BullMQ ignores an add whose jobId already exists, so
 * scheduling twice cannot create two jobs. Not "reservation:{id}" as the sprint plan wrote:
 * BullMQ 6 rejects a ':' in custom ids ("Custom Id cannot contain :").
 * @param {string} reservationId
 */
export function reservationExpiryJobId(reservationId) {
  return `reservation-${reservationId}`;
}

// Namespaces every BullMQ key, so the queue Redis can be inspected without guessing.
export const QUEUE_PREFIX = 'flickbook';

// Retries for a failing handler; after the last attempt the job stays in the failed set,
// where the admin failed-job view (GET /admin/jobs/failed) shows it.
export const defaultJobOptions = Object.freeze({
  attempts: env.QUEUE_JOB_ATTEMPTS,
  backoff: { type: 'exponential', delay: env.QUEUE_JOB_BACKOFF_MS },
  removeOnComplete: { age: 24 * 3600, count: 1000 },
  removeOnFail: { age: env.QUEUE_FAILED_JOB_RETENTION_DAYS * 24 * 3600 },
});

/**
 * Connection options for BullMQ. BullMQ opens its own ioredis connections from these (it
 * needs blocking connections for workers, so the shared `redisQueue` client is not reused).
 * Producers keep no offline queue, so commands are not piled up while Redis is down. An add
 * still waits for the first connection, so every API caller bounds it with a timeout
 * (QUEUE_ENQUEUE_TIMEOUT_MS) and decides what a failure means (S6-06).
 * @param {{ producer?: boolean }} [options]
 */
export function queueConnection({ producer = false } = {}) {
  return {
    url: env.REDIS_QUEUE_URL,
    connectionName: producer ? 'flickbook-queue-producer' : 'flickbook-queue-worker',
    ...(producer ? { enableOfflineQueue: false, maxRetriesPerRequest: 1 } : {}),
  };
}

const queues = new Map();

/**
 * The process-wide producer for a queue, created on first use. The API only creates the queues
 * it actually touches, so a process that never enqueues opens no BullMQ connection.
 * @param {string} name One of QueueNames.
 */
export function getQueue(name) {
  if (!Object.values(QueueNames).includes(name)) {
    throw new Error(`Unknown queue: ${name}`);
  }
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, {
      connection: queueConnection({ producer: true }),
      prefix: QUEUE_PREFIX,
      defaultJobOptions,
      // Not skipWaitingForReady: in BullMQ 6 a Queue whose first connect fails that way stays
      // broken even after Redis returns. Callers bound the wait with a timeout instead.
    });
    // Connection errors are reported through Redis health checks and enqueue failures;
    // listening here stops them from becoming unhandled 'error' events.
    queue.on('error', () => {});
    queues.set(name, queue);
  }
  return queue;
}

/** Closes every producer this process opened. Safe to call more than once. */
export async function closeQueues() {
  const open = [...queues.values()];
  queues.clear();
  await Promise.allSettled(open.map((queue) => queue.close()));
}
