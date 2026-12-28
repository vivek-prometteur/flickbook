import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import {
  bookingConfirmationJobId,
  getQueue,
  JobNames,
  QueueNames,
} from '../../shared/queue/queues.js';
import { withTimeout } from '../../shared/utils/withTimeout.js';

/**
 * Schedules the booking confirmation of a payment that is already committed as SUCCEEDED (S8-02).
 * Best effort, bounded by QUEUE_ENQUEUE_TIMEOUT_MS, never throws: if it is lost, the capture
 * webhook confirms the booking.
 * @param {string} paymentId
 */
export async function scheduleBookingConfirmation(paymentId) {
  try {
    await withTimeout(
      getQueue(QueueNames.PAYMENT_WEBHOOKS).add(
        JobNames.CONFIRM_BOOKING,
        { paymentId },
        { jobId: bookingConfirmationJobId(paymentId) },
      ),
      env.QUEUE_ENQUEUE_TIMEOUT_MS,
      'booking confirmation enqueue',
    );
  } catch (error) {
    logger.warn(
      { err: error, paymentId },
      'Could not schedule the booking confirmation; the capture webhook will confirm it',
    );
  }
}
