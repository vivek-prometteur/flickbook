import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import {
  getQueue,
  JobNames,
  QueueNames,
  reservationExpiryJobId,
} from '../../shared/queue/queues.js';
import { withTimeout } from '../../shared/utils/withTimeout.js';

// The job runs this long after expires_at, so a small clock difference between this process
// and PostgreSQL (whose clock set expires_at) does not wake it while the hold is still live.
export const EXPIRY_JOB_GRACE_MS = 1000;

/**
 * Schedules the expiry job of a hold that was just COMMITTED (S6-02, R6). Call it only after
 * the transaction commits: a job for a rolled-back reservation would point at nothing.
 *
 * Best effort by design: Redis is not the source of truth (CLAUDE.md §4.1). If the enqueue
 * fails or takes longer than QUEUE_ENQUEUE_TIMEOUT_MS, the reservation still stands and the
 * request still succeeds; until the job runs, request-time expiry (S5-08) already treats the
 * hold as expired after expires_at, and the sweeper (S6-04) releases its seats (S6-06).
 * Never throws.
 *
 * Measured in S6-06 (tests/integration/reservations.redisDown.test.js): after a drop on a live
 * connection the add fails at once (no offline queue). If this process has never reached the
 * queue Redis, the add waits for the first connection: our timeout returns, but BullMQ may still
 * send the job once Redis is back. That late job is harmless: one job id per reservation, and
 * the processor decides from the database (S6-03).
 * @param {{ id: string, expiresAt: string | Date }} reservation
 */
export async function scheduleReservationExpiry({ id, expiresAt }) {
  const delay = Math.max(0, new Date(expiresAt).getTime() - Date.now()) + EXPIRY_JOB_GRACE_MS;
  try {
    await withTimeout(
      getQueue(QueueNames.RESERVATION_EXPIRY).add(
        JobNames.EXPIRE_RESERVATION,
        { reservationId: id },
        { jobId: reservationExpiryJobId(id), delay },
      ),
      env.QUEUE_ENQUEUE_TIMEOUT_MS,
      'reservation expiry enqueue',
    );
  } catch (error) {
    logger.warn(
      { err: error, reservationId: id },
      'Could not schedule the reservation expiry job; the sweeper will expire it',
    );
  }
}
