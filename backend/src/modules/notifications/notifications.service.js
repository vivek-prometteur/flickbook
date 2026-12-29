// Outbox subscribers that decide who gets which email (S10-04 to S10-06; spec §3.8). They only
// store PENDING notifications; notifications.sender.js sends them. An event can arrive more than
// once: the dedupe key says what the email is about, so the second time nothing is added.
import * as bookingsService from '../bookings/bookings.service.js';
import * as paymentsService from '../payments/payments.service.js';
import * as refundsService from '../refunds/refunds.service.js';
import { NotificationType } from './notification.model.js';
import * as notificationsRepository from './notifications.repository.js';

/** Outbox `booking:confirmed`. */
export async function onBookingConfirmed({ payload: { bookingId } }) {
  await notificationsRepository.insertNotifications([
    {
      userId: await bookingsService.getBookingOwner(bookingId),
      type: NotificationType.BOOKING_CONFIRMED,
      dedupeKey: `booking-confirmed:${bookingId}`,
      data: { bookingId },
    },
  ]);
}

/**
 * Outbox `booking:cancelled`. Only when the show was cancelled: a customer who cancelled the
 * booking hears about it with the refund.
 */
export async function onBookingCancelled({ payload: { bookingId, refundId, reason } }) {
  if (reason !== refundsService.RefundReason.SHOW_CANCELLED) return;
  await notificationsRepository.insertNotifications([
    {
      userId: await bookingsService.getBookingOwner(bookingId),
      type: NotificationType.SHOW_CANCELLED,
      dedupeKey: `show-cancelled:${bookingId}`,
      data: { bookingId, refundId },
    },
  ]);
}

/**
 * Outbox `show:rescheduled` (S10-06, spec 12.2.6): one email for every booking that was CONFIRMED
 * at the old time. A booking made later was made at the new one. At most one per seat of a screen.
 */
export async function onShowRescheduled({ payload }) {
  const { showId, showVersion, previousStartTime, startTime, rescheduledAt } = payload;
  const bookings = await bookingsService.findConfirmedBookingsOfShow({
    showId,
    createdBefore: rescheduledAt,
  });
  await notificationsRepository.insertNotifications(
    bookings.map(({ id: bookingId, userId }) => ({
      userId,
      type: NotificationType.SHOW_RESCHEDULED,
      dedupeKey: `show-rescheduled:${bookingId}:${showVersion}`,
      data: { bookingId, previousStartTime, startTime },
    })),
  );
}

/** Outbox `refund:initiated` and `refund:completed`; also for payments that got no booking. */
const onRefund =
  (type, key) =>
  async ({ payload: { refundId, paymentId } }) => {
    const { userId } = await paymentsService.getPaymentContext(paymentId);
    await notificationsRepository.insertNotifications([
      { userId, type, dedupeKey: `${key}:${refundId}`, data: { refundId } },
    ]);
  };

export const onRefundInitiated = onRefund(NotificationType.REFUND_INITIATED, 'refund-initiated');
export const onRefundCompleted = onRefund(NotificationType.REFUND_COMPLETED, 'refund-completed');
