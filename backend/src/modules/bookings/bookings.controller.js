import { cancelBooking } from './bookingCancellation.js';
import { getBookingRefunds } from './bookingRefunds.js';
import * as bookingsService from './bookings.service.js';

export async function list(req, res) {
  const { bookings, pagination } = await bookingsService.listBookings({
    userId: req.auth.userId,
    ...req.valid.query,
  });
  res.json({ data: { bookings, pagination } });
}

export async function getTicket(req, res) {
  const ticket = await bookingsService.getBookingTicket({
    userId: req.auth.userId,
    bookingId: req.valid.params.bookingId,
  });
  // Whoever has the token gets in: it must not stay in any cache.
  res.set('Cache-Control', 'no-store');
  res.json({ data: { ticket } });
}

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
