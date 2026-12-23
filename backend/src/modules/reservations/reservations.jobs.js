import { DelayedError, UnrecoverableError } from 'bullmq';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { getQueue, JobNames, QueueNames, SchedulerIds } from '../../shared/queue/queues.js';
import { EXPIRY_JOB_GRACE_MS } from './reservationExpiry.js';
import {
  ExpiryOutcome,
  expireReservation,
  sweepExpiredReservations,
} from './reservations.service.js';

const expiryJobDataSchema = z.object({ reservationId: z.uuid() });

/**
 * `expire-reservation` processor (S6-03), run by the worker on queue `reservation-expiry`.
 * - EXPIRED / NOT_ACTIVE / NOT_FOUND: done; the outcome is the job's return value. Running the
 *   same job again finds the hold no longer ACTIVE and changes nothing.
 * - NOT_DUE (woke before expires_at by the database clock): the job is put back to wait for the
 *   time left plus the grace, without using an attempt.
 * - Malformed data: fails at once without retries (retrying cannot fix it).
 * - Lock contention or a database error: thrown, so BullMQ retries with backoff
 *   (QUEUE_JOB_ATTEMPTS); if every attempt fails, the S6-04 sweeper still expires the hold.
 * @param {import('bullmq').Job} job
 * @param {{ logger: import('pino').Logger, token?: string }} ctx
 */
async function expireReservationJob(job, { logger, token }) {
  const parsed = expiryJobDataSchema.safeParse(job.data);
  if (!parsed.success) throw new UnrecoverableError('Invalid expire-reservation job data');
  const { reservationId } = parsed.data;

  const result = await expireReservation(reservationId);

  if (result.outcome === ExpiryOutcome.NOT_DUE) {
    const delayMs = result.msUntilExpiry + EXPIRY_JOB_GRACE_MS;
    logger.info({ reservationId, delayMs }, 'Reservation not due yet; expiry job waits again');
    await job.moveToDelayed(Date.now() + delayMs, token);
    throw new DelayedError();
  }

  logger.info({ reservationId, ...result }, 'Reservation expiry job done');
  return result;
}

/** Handlers of queue `reservation-expiry`, by job name (registered in workerServer.js). */
export const reservationExpiryHandlers = Object.freeze({
  [JobNames.EXPIRE_RESERVATION]: expireReservationJob,
});

/**
 * `sweep-expired-reservations` processor (S6-04), run on queue `maintenance` by the Job
 * Scheduler below. Errors are thrown, so the run shows in the failed-job view; it is not
 * retried, because the next run (RESERVATION_SWEEP_EVERY_MS later) does the same work.
 * @param {import('bullmq').Job} _job
 * @param {{ logger: import('pino').Logger }} ctx
 */
async function sweepExpiredReservationsJob(_job, { logger }) {
  const result = await sweepExpiredReservations();
  // Quiet when there was nothing to do: this runs every minute.
  if (result.expired > 0) logger.info(result, 'Reservation sweep expired holds');
  return result;
}

/** Handlers of queue `maintenance` owned by reservations, by job name. */
export const reservationMaintenanceHandlers = Object.freeze({
  [JobNames.SWEEP_EXPIRED_RESERVATIONS]: sweepExpiredReservationsJob,
});

/**
 * Creates or updates the sweeper's Job Scheduler (S6-04; BullMQ Job Schedulers, no node-cron).
 * Called on every worker start: the upsert is keyed by SchedulerIds.RESERVATION_SWEEPER, so
 * several workers or restarts keep exactly one schedule, and a changed interval replaces the
 * old one. BullMQ keeps one pending job per scheduler, so a slow run cannot pile up others.
 */
export async function registerReservationSweeper() {
  await getQueue(QueueNames.MAINTENANCE).upsertJobScheduler(
    SchedulerIds.RESERVATION_SWEEPER,
    { every: env.RESERVATION_SWEEP_EVERY_MS },
    {
      name: JobNames.SWEEP_EXPIRED_RESERVATIONS,
      data: {},
      opts: {
        attempts: 1,
        removeOnComplete: { count: 100 },
      },
    },
  );
}
