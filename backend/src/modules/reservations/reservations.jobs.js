import { DelayedError, UnrecoverableError } from 'bullmq';
import { z } from 'zod';
import { JobNames } from '../../shared/queue/queues.js';
import { EXPIRY_JOB_GRACE_MS } from './reservationExpiry.js';
import { ExpiryOutcome, expireReservation } from './reservations.service.js';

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
