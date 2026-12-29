import * as bookingsService from './bookings.service.js';

export async function get(req, res) {
  const booking = await bookingsService.getBooking({
    userId: req.auth.userId,
    bookingId: req.valid.params.bookingId,
  });
  res.json({ data: { booking } });
}
