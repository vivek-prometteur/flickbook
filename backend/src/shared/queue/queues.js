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
});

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
 * Producers fail fast when Redis is down (no offline queue), so an API request never hangs on
 * an enqueue; the caller decides what a failure means (S6-06).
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
