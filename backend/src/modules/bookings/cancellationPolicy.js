import { DateTime } from 'luxon';
import { env } from '../../config/env.js';
import * as showsService from '../shows/shows.service.js';
import { BookingStatus } from './booking.model.js';

/**
 * Until when the customer may cancel a booking (D7): BOOKING_CANCELLATION_CUTOFF_MINUTES before
 * the show starts, elapsed time on the UTC instant, so timezone and DST never move it. Null when
 * it cannot be cancelled now: the time has come (the exact instant is too late), the booking is
 * cancelled, or the show is not SCHEDULED (a cancelled show refunds its bookings itself, D10).
 * @param {{ bookingStatus: string, show: { status: string, startTime: Date | string } }} params
 * @param {DateTime} [now]
 * @returns {DateTime | null} UTC
 */
export function cancellableUntil({ bookingStatus, show }, now = DateTime.now()) {
  if (bookingStatus !== BookingStatus.CONFIRMED) return null;
  if (show.status !== showsService.ShowStatus.SCHEDULED) return null;
  const until = DateTime.fromJSDate(new Date(show.startTime))
    .toUTC()
    .minus({ minutes: env.BOOKING_CANCELLATION_CUTOFF_MINUTES });
  return now < until ? until : null;
}
