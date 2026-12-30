// Customer cancellation (S9-02). Its own file because it needs the payments module, which itself
// uses bookings.service to confirm: this way no two files import each other.
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import { TransitionDecision } from '../../shared/utils/stateTransitions.js';
import * as outboxService from '../outbox/outbox.service.js';
import * as paymentsService from '../payments/payments.service.js';
import * as refundsService from '../refunds/refunds.service.js';
import * as showsService from '../shows/shows.service.js';
import * as ticketsService from '../tickets/tickets.service.js';
import { BookingStatus, decideBookingTransition } from './booking.model.js';
import * as bookingsRepository from './bookings.repository.js';
import { bookingNotFound, getBooking } from './bookings.service.js';
import { cancellableUntil } from './cancellationPolicy.js';

/**
 * Cancels the caller's whole booking (S9-02; spec 12.5.2; D7, D8, D11). One short transaction,
 * all or nothing: booking and its seat lines CANCELLED, seats back on sale, a PENDING refund of
 * the ticket subtotal (the convenience fee is kept), and the outbox events. No gateway call: the
 * refund worker (S9-03) sends the money.
 * - Not the caller's, or unknown → 404 BOOKING_NOT_FOUND.
 * - Too late (D7), or the show is no longer SCHEDULED → 409 BOOKING_CANCELLATION_CLOSED.
 * - The ticket was already scanned → 409 TICKET_ALREADY_USED (12.5.11).
 * - Already cancelled → nothing changes and the same answer is returned, so a retry is safe even
 *   with a new Idempotency-Key.
 * Lock order: booking → payment → show FOR SHARE → its seats in seat_id order → ticket. Confirmation takes
 * reservation → payment → show → seats and a new hold show → seats, so no cycle is possible.
 * @param {{ userId: string, bookingId: string }} params
 * @returns {Promise<{ booking: object, refund: { status: string, reason: string,
 *   amountPaise: number } | null }>}
 */
export async function cancelBooking({ userId, bookingId }) {
  const { paymentId, refundId } = await withLockRetry(() => cancelOnce({ userId, bookingId }), {
    label: 'bookings:cancel',
    retries: env.DB_LOCK_RETRY_MAX,
    baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
  });
  if (refundId) logger.info({ bookingId, refundId }, 'Booking cancelled by the customer');
  const [booking, refund] = await Promise.all([
    getBooking({ userId, bookingId }),
    refundsService.getRefundOfPayment(paymentId),
  ]);
  return { booking, refund };
}

/** One attempt of cancelBooking: a single transaction. No refundId: it was already cancelled. */
function cancelOnce({ userId, bookingId }) {
  return sequelize.transaction(async (transaction) => {
    await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
    const booking = await bookingsRepository.lockBookingOfUser(bookingId, userId, transaction);
    if (!booking) throw bookingNotFound();
    const payment = await paymentsService.lockPaymentOfBooking(booking.id, transaction);
    const decision = decideBookingTransition(booking.status, BookingStatus.CANCELLED);
    if (decision === TransitionDecision.NOOP) return { paymentId: payment.id };

    // Judged after the lock: a reschedule can no longer move the start under us.
    const show = await showsService.lockShow(booking.showId, transaction);
    if (!cancellableUntil({ bookingStatus: booking.status, show })) {
      throw new AppError({
        code: ErrorCodes.BOOKING_CANCELLATION_CLOSED,
        status: 409,
        message: 'This booking can no longer be cancelled',
      });
    }

    // Subtotal only (D8). Tax is 0 while GST is deferred (D9); refunding it needs a decision.
    const refundId = await cancelLockedBooking(
      {
        booking,
        payment,
        amountPaise: booking.subtotalPaise,
        reason: refundsService.RefundReason.BOOKING_CANCELLED,
        evenIfScanned: false,
      },
      transaction,
    );
    return { paymentId: payment.id, refundId };
  });
}

/**
 * Cancels a CONFIRMED booking the caller has locked, with its payment: seats released, booking and
 * seat lines CANCELLED, ticket VOID, PENDING refund of `amountPaise`, outbox `booking:cancelled`.
 * The policy (whether, how much, why) is the caller's: the customer (S9-02), a cancelled show
 * (S9-05) or an admin (S11-06). `evenIfScanned`: also when the customer was already let in; the
 * ticket then stays USED.
 * @param {{ booking: { id: string, reservationId: string, showId: string, status: string },
 *   payment: object, amountPaise: number, reason: string, evenIfScanned: boolean }} params
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<string>} the refund id
 */
export async function cancelLockedBooking(
  { booking, payment, amountPaise, reason, evenIfScanned },
  transaction,
) {
  const decision = decideBookingTransition(booking.status, BookingStatus.CANCELLED);
  if (decision !== TransitionDecision.APPLY) {
    throw new Error(`Booking ${booking.id} is ${booking.status} and cannot be cancelled`);
  }
  const seatIds = await showsService.releaseBookedSeats(booking.reservationId, transaction);
  const lines = await bookingsRepository.cancelBooking(booking.id, transaction);
  // Cannot happen; if our own rows disagree, roll back rather than release part of a booking.
  if (seatIds.length === 0 || seatIds.length !== lines) {
    throw new Error(`Cancelling booking: ${seatIds.length} booked seats, ${lines} seat lines`);
  }
  const voided = await ticketsService.voidTicket(booking.id, transaction);
  if (!voided && !evenIfScanned) {
    throw new AppError({
      code: ErrorCodes.TICKET_ALREADY_USED,
      status: 409,
      message: 'The ticket was already used, so the booking cannot be cancelled',
    });
  }
  const refund = await refundsService.requestRefund({ payment, amountPaise, reason }, transaction);
  await outboxService.addEvent(
    {
      aggregateType: 'booking',
      aggregateId: booking.id,
      eventType: outboxService.OutboxEventType.BOOKING_CANCELLED,
      payload: { bookingId: booking.id, showId: booking.showId, refundId: refund.id, reason },
    },
    transaction,
  );
  return refund.id;
}
