// D2 booking cutoff (S4-06), shared so modules that filter by bookability in SQL (shows listing,
// the movies city filter) use the same rule as isBookable without importing the shows service.
// The cutoff is elapsed minutes on the UTC instant: theatre timezone and DST never move it.
import { DateTime } from 'luxon';
import { env } from '../../config/env.js';

/**
 * When online booking for a show closes: start minus the cutoff.
 * @param {Date | DateTime} startTime
 * @returns {DateTime} UTC.
 */
export function bookingClosesAt(startTime) {
  const start = startTime instanceof Date ? DateTime.fromJSDate(startTime) : startTime;
  return start.toUTC().minus({ minutes: env.BOOKING_CUTOFF_MINUTES });
}

/**
 * The SQL form of "still open for booking": a SCHEDULED show is bookable now exactly when
 * start_time > this instant (equivalent to now < bookingClosesAt(start_time)).
 * @param {DateTime} [now]
 * @returns {Date}
 */
export function bookableStartsAfter(now = DateTime.now()) {
  return now.toUTC().plus({ minutes: env.BOOKING_CUTOFF_MINUTES }).toJSDate();
}
