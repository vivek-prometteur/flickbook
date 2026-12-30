// An admin cancels a customer's booking (S11-06; spec 12.8.6, 12.8.9). The only way an admin can
// touch a confirmed booking: it is never edited in place. A wrong booking is cancelled and
// refunded, and the customer books again. Own file for the same reason as bookingCancellation.js.
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import * as audit from '../audit/audit.service.js';
import * as paymentsService from '../payments/payments.service.js';
import * as refundsService from '../refunds/refunds.service.js';
import * as showsService from '../shows/shows.service.js';
import { BookingStatus } from './booking.model.js';
import { cancelLockedBooking } from './bookingCancellation.js';
import * as bookingsRepository from './bookings.repository.js';
import { bookingNotFound } from './bookings.service.js';

/**
 * Cancels a booking and requests its refund, whatever the customer's own deadline (D7), also after
 * the show or when the ticket was scanned. The amount is one of the two approved ones, never a
 * free figure: the tickets (D8), or everything paid, fee included (D10).
 * - Unknown → 404 BOOKING_NOT_FOUND.
 * - Already cancelled → 409 BOOKING_NOT_CONFIRMED; so is the booking of a cancelled show, which is
 *   refunded in full by itself (S9-05).
 * Audited in the same transaction. Lock order as in cancelBooking.
 * @param {{ actorUserId: string, bookingId: string, refundFee: boolean, reason: string,
 *   requestId?: string }} params
 * @returns {Promise<{ refundId: string }>}
 */
export async function cancelBookingAsAdmin(params) {
  const refundId = await withLockRetry(
    () => sequelize.transaction((transaction) => cancelOnce(params, transaction)),
    {
      label: 'bookings:cancel-as-admin',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    },
  );
  logger.info({ bookingId: params.bookingId, refundId }, 'Booking cancelled by an admin');
  return { refundId };
}

async function cancelOnce({ actorUserId, bookingId, refundFee, reason, requestId }, transaction) {
  await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
  const booking = await bookingsRepository.lockBooking(bookingId, transaction);
  if (!booking) throw bookingNotFound();
  const payment = await paymentsService.lockPaymentOfBooking(booking.id, transaction);
  const show = await showsService.lockShow(booking.showId, transaction);
  if (
    booking.status !== BookingStatus.CONFIRMED ||
    show.status === showsService.ShowStatus.CANCELLED
  ) {
    throw new AppError({
      code: ErrorCodes.BOOKING_NOT_CONFIRMED,
      status: 409,
      message: 'This booking is already cancelled, or its show is',
    });
  }
  const amountPaise = refundFee ? payment.amountPaise : booking.subtotalPaise;
  const refundId = await cancelLockedBooking(
    {
      booking,
      payment,
      amountPaise,
      reason: refundsService.RefundReason.ADMIN_REFUND,
      evenIfScanned: true,
    },
    transaction,
  );
  await audit.record(
    {
      actor: audit.userActor(actorUserId),
      action: audit.AuditActions.BOOKING_CANCELLED_BY_ADMIN,
      entity: { type: audit.AuditEntities.BOOKING, id: booking.id },
      before: { status: booking.status },
      after: { status: BookingStatus.CANCELLED, refundId, refundPaise: amountPaise },
      reason,
      metadata: { showStatus: show.status },
      requestId,
    },
    { transaction },
  );
  return refundId;
}
