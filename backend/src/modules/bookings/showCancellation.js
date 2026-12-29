// What a cancelled show still owes its customers (S9-05; spec §11.1, 12.5.3; D10). The admin's
// request only marks the show CANCELLED (shows.cancelShow); from that commit no new hold or
// booking of it is possible. This runs in the worker from a Job Scheduler and does the rest:
// - live holds → CANCELLED, their seats released, in batches;
// - confirmed bookings → CANCELLED with a full refund, fee included, one transaction each.
// Money is sent by the refund worker (S9-03). A hold already being paid gets its money back when
// the payment arrives (S8-04).
//
// Resumable without any stored progress: the work left is what is still ACTIVE or CONFIRMED on a
// CANCELLED show. After a crash the next run continues; a finished booking is never picked again.
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import * as paymentsService from '../payments/payments.service.js';
import * as refundsService from '../refunds/refunds.service.js';
import * as reservationsService from '../reservations/reservations.service.js';
import { cancelLockedBooking } from './bookingCancellation.js';
import * as bookingsRepository from './bookings.repository.js';

const BATCH_SIZE = 100;
// A run stops after this long; the next run continues. Keeps worker shutdown quick.
const RUN_BUDGET_MS = 5000;

/**
 * Cancels one booking of a cancelled show and requests its full refund (D10), all or nothing.
 * Lock order booking → payment → seats, as in cancelBooking. The show needs no lock: CANCELLED
 * is final.
 * @returns {Promise<string | null>} the refund id; null when the booking is no longer CONFIRMED,
 *   or someone else holds it (the next run looks again)
 */
function cancelBookingOfCancelledShow(bookingId) {
  return withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        const booking = await bookingsRepository.lockBookingOfCancelledShow(bookingId, transaction);
        if (!booking) return null;
        const payment = await paymentsService.lockPaymentOfBooking(booking.id, transaction);
        const { refundId } = await cancelLockedBooking(
          {
            booking,
            payment,
            amountPaise: payment.amountPaise,
            reason: refundsService.RefundReason.SHOW_CANCELLED,
          },
          transaction,
        );
        return refundId;
      }),
    {
      label: 'bookings:cancel-of-show',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    },
  );
}

/**
 * One run. Safe to repeat and to run in several workers at once. A booking that fails is logged
 * and tried again next run; it does not hold up the others.
 * @returns {Promise<{ holdsReleased: number, bookingsCancelled: number, errors: number }>}
 */
export async function settleCancelledShows() {
  const stopAt = Date.now() + RUN_BUDGET_MS;
  const counts = { holdsReleased: 0, bookingsCancelled: 0, errors: 0 };
  try {
    counts.holdsReleased = await reservationsService.cancelHoldsOfCancelledShows();
  } catch (error) {
    counts.errors += 1;
    logger.error({ err: error }, 'Holds of cancelled shows could not be released');
  }

  let afterId = null;
  while (Date.now() < stopAt) {
    const ids = await bookingsRepository.findBookingsOfCancelledShows({
      afterId,
      limit: BATCH_SIZE,
    });
    for (const bookingId of ids) {
      if (Date.now() >= stopAt) break;
      try {
        const refundId = await cancelBookingOfCancelledShow(bookingId);
        if (refundId) {
          counts.bookingsCancelled += 1;
          logger.info({ bookingId, refundId }, 'Booking cancelled with its show');
        }
      } catch (error) {
        counts.errors += 1;
        logger.error({ err: error, bookingId }, 'Booking of a cancelled show was not cancelled');
      }
    }
    if (ids.length < BATCH_SIZE) break;
    afterId = ids.at(-1);
  }
  return counts;
}
