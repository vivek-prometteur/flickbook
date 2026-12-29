// Refund status of a booking (S9-06). Its own file for the same reason as bookingCancellation.js:
// it needs the payments module, which itself uses bookings.service.
import * as paymentsService from '../payments/payments.service.js';
import * as refundsService from '../refunds/refunds.service.js';
import * as bookingsRepository from './bookings.repository.js';
import { bookingNotFound } from './bookings.service.js';

/**
 * The refunds of the caller's own booking with their timeline: empty while it is not cancelled,
 * then one (no partial refunds, D11). Another customer's booking or an unknown id → 404
 * BOOKING_NOT_FOUND. Nothing is written.
 * @param {{ userId: string, bookingId: string }} params
 * @returns {Promise<object[]>}
 */
export async function getBookingRefunds({ userId, bookingId }) {
  const booking = await bookingsRepository.findBookingOfUser(bookingId, userId);
  if (!booking) throw bookingNotFound();
  const paymentId = await paymentsService.getPaymentIdOfBooking(booking.id);
  const refund = await refundsService.getRefundWithTimeline(paymentId);
  return refund ? [refund] : [];
}
