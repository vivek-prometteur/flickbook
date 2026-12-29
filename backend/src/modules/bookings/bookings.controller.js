import { cancelBooking } from './bookingCancellation.js';
import { getBookingRefunds } from './bookingRefunds.js';
import * as bookingsService from './bookings.service.js';

export async function get(req, res) {
  const booking = await bookingsService.getBooking({
    userId: req.auth.userId,
    bookingId: req.valid.params.bookingId,
  });
  res.json({ data: { booking } });
}

export async function listRefunds(req, res) {
  const refunds = await getBookingRefunds({
    userId: req.auth.userId,
    bookingId: req.valid.params.bookingId,
  });
  res.json({ data: { refunds } });
}

export async function cancel(req, res) {
  const { booking, refund } = await cancelBooking({
    userId: req.auth.userId,
    bookingId: req.valid.params.bookingId,
  });
  res.json({ data: { booking, refund } });
}
