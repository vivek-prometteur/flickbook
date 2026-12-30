// The emails (S10-05): plain text, en-IN (D16), times on the theatre's clock. Everything is read
// when the email is sent, so a retry hours later still tells the current state; only a reschedule
// carries its own two times. renderNotification returns null when the email is no longer true.
import { DateTime } from 'luxon';
import * as bookingsService from '../bookings/bookings.service.js';
import * as paymentsService from '../payments/payments.service.js';
import * as refundsService from '../refunds/refunds.service.js';
import * as showsService from '../shows/shows.service.js';
import { NotificationType } from './notification.model.js';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const money = (paise) => rupees.format(paise / 100);

const showTime = (iso, timezone) =>
  DateTime.fromISO(iso, { zone: timezone })
    .setLocale('en-IN')
    .toFormat("ccc, d LLL yyyy 'at' h:mm a");

const place = ({ theatre, screen }) => `${theatre.name}, ${screen.name}\n${theatre.address}`;
const seatList = (seats) => seats.map((seat) => `${seat.rowLabel}${seat.seatNumber}`).join(', ');

/** Why the customer gets money back, by refund reason. */
const REFUND_REASONS = Object.freeze({
  LATE_PAYMENT: 'Your payment arrived after your seat hold had ended, so no booking was made.',
  DUPLICATE_PAYMENT: 'You paid more than once for the same seats.',
  SHOW_NOT_SCHEDULED: 'The show was cancelled before your booking was confirmed.',
  BOOKING_FAILED: 'We could not complete your booking.',
  BOOKING_CANCELLED: 'You cancelled your booking. The convenience fee is not refunded.',
  SHOW_CANCELLED: 'The show was cancelled.',
  ADMIN_REFUND: 'We cancelled your booking and are refunding it.',
});

async function bookingConfirmed({ bookingId }) {
  const { reference, status, totalPaise, show, seats } =
    await bookingsService.describeBooking(bookingId);
  if (status !== bookingsService.BookingStatus.CONFIRMED) return null;
  return {
    subject: `Booking confirmed: ${show.movie.title} (${reference})`,
    lines: [
      `Your booking ${reference} is confirmed.`,
      `${show.movie.title}\n${showTime(show.startTime, show.timezone)}\n${place(show)}`,
      `Seats: ${seatList(seats)}\nPaid: ${money(totalPaise)}`,
    ],
  };
}

async function showCancelled({ bookingId, refundId }) {
  const [{ reference, show, seats }, refund] = await Promise.all([
    bookingsService.describeBooking(bookingId),
    refundsService.describeRefund(refundId),
  ]);
  return {
    subject: `Show cancelled: ${show.movie.title} (${reference})`,
    lines: [
      `We are sorry: this show was cancelled, and your booking ${reference} with it.`,
      `${show.movie.title}\n${showTime(show.startTime, show.timezone)}\n${place(show)}`,
      `Seats: ${seatList(seats)}`,
      `You get the full amount back, ${money(refund.amountPaise)}, to the way you paid. There is nothing you need to do.`,
    ],
  };
}

async function showRescheduled({ bookingId, previousStartTime, startTime }) {
  const { reference, status, show, seats } = await bookingsService.describeBooking(bookingId);
  if (status !== bookingsService.BookingStatus.CONFIRMED) return null;
  return {
    subject: `New show time: ${show.movie.title} (${reference})`,
    lines: [
      `The show of your booking ${reference} has a new time.`,
      `${show.movie.title}\n${place(show)}`,
      `New time: ${showTime(startTime, show.timezone)}\nOld time: ${showTime(previousStartTime, show.timezone)}`,
      `Your seats stay the same: ${seatList(seats)}`,
    ],
  };
}

/** The refund, and what was paid for: the booking if there was one. */
async function refundContext(refundId) {
  const refund = await refundsService.describeRefund(refundId);
  const { bookingId, showId } = await paymentsService.getPaymentContext(refund.paymentId);
  const { movie } = await showsService.describeShow(showId);
  const reference = bookingId
    ? (await bookingsService.describeBooking(bookingId)).reference
    : undefined;
  return {
    amount: money(refund.amountPaise),
    reason: REFUND_REASONS[refund.reason],
    subject: reference ? `${movie.title} (${reference})` : movie.title,
    paidFor: reference ? `your booking ${reference} (${movie.title})` : movie.title,
  };
}

async function refundInitiated({ refundId }) {
  const { amount, reason, subject, paidFor } = await refundContext(refundId);
  return {
    subject: `Refund started: ${subject}`,
    lines: [
      reason,
      `We have started a refund of ${amount} for ${paidFor}, to the way you paid. We will write again when it is completed.`,
    ],
  };
}

async function refundCompleted({ refundId }) {
  const { amount, subject, paidFor } = await refundContext(refundId);
  return {
    subject: `Refund completed: ${subject}`,
    lines: [
      `Your refund of ${amount} for ${paidFor} is completed.`,
      'Your bank may need a few days to show it on your statement.',
    ],
  };
}

const templates = Object.freeze({
  [NotificationType.BOOKING_CONFIRMED]: bookingConfirmed,
  [NotificationType.SHOW_CANCELLED]: showCancelled,
  [NotificationType.SHOW_RESCHEDULED]: showRescheduled,
  [NotificationType.REFUND_INITIATED]: refundInitiated,
  [NotificationType.REFUND_COMPLETED]: refundCompleted,
});

/**
 * @param {{ type: string, data: object }} notification
 * @param {{ fullName: string }} user
 * @returns {Promise<{ subject: string, text: string } | null>} null: no longer true, do not send
 */
export async function renderNotification({ type, data }, { fullName }) {
  const content = await templates[type](data);
  if (!content) return null;
  const text = [`Hello ${fullName},`, ...content.lines, 'FlickBook'].join('\n\n');
  return { subject: content.subject, text };
}
