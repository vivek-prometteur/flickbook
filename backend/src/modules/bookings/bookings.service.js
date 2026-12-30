import { DateTime } from 'luxon';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { insertWithFreshReference } from '../../shared/utils/referenceCode.js';
import * as outboxService from '../outbox/outbox.service.js';
import * as reservationsService from '../reservations/reservations.service.js';
import * as showsService from '../shows/shows.service.js';
import * as ticketsService from '../tickets/tickets.service.js';
import * as bookingsRepository from './bookings.repository.js';
import { cancellableUntil } from './cancellationPolicy.js';

export { BookingStatus } from './booking.model.js';

export const ConfirmOutcome = Object.freeze({
  CONFIRMED: 'CONFIRMED',
  // The reservation already has a booking, paid by another payment.
  ALREADY_BOOKED: 'ALREADY_BOOKED',
  // Expired (also when no job has marked it yet) or cancelled: a late payment (D5, R7).
  // SHOW_NOT_SCHEDULED instead when the show was cancelled: that is what the customer is told.
  RESERVATION_ENDED: 'RESERVATION_ENDED',
  SHOW_NOT_SCHEDULED: 'SHOW_NOT_SCHEDULED',
  // Not every seat is still held by this reservation.
  SEATS_NOT_HELD: 'SEATS_NOT_HELD',
  AMOUNT_MISMATCH: 'AMOUNT_MISMATCH',
});

/**
 * Turns a paid reservation into a booking (S8-02; spec §9.2 steps 6–10, CLAUDE.md §4.2, §4.7).
 * Runs inside the caller's short transaction. The caller has locked the reservation row FOR
 * UPDATE and then the payment row, and the payment is SUCCEEDED (captured, amount and currency
 * verified against the gateway). Lock order from there: show FOR SHARE → its seats in seat_id
 * order, the same as a new hold and the layout rebuild.
 *
 * Confirms only while the reservation is ACTIVE and not past expires_at, the show is SCHEDULED,
 * every seat is still RESERVED by this reservation, and the payment's subtotal equals the held
 * prices. The D2 booking cutoff limits new holds, not a hold being paid. Otherwise nothing is
 * written and the reason is returned: the money was taken, so the caller must still record the
 * payment and its refund (S8-04).
 *
 * On success, all or nothing with the caller's changes: booking (reference D18, redrawn if taken,
 * S8-03) + seat snapshots, seats BOOKED, reservation CONFIRMED, ticket (S11-01), outbox events.
 * @param {{ reservation: { id: string, userId: string, showId: string, status: string },
 *   payment: { subtotalPaise: number, feePaise: number, taxPaise: number, amountPaise: number,
 *   currency: string } }} params reservation from lockReservationForConfirmation
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ outcome: string, bookingId?: string, reference?: string }>}
 */
export async function confirmBooking({ reservation, payment }, transaction) {
  const { ReservationStatus } = reservationsService;
  if (reservation.status === ReservationStatus.CONFIRMED) {
    return { outcome: ConfirmOutcome.ALREADY_BOOKED };
  }
  const { ShowStatus } = showsService;
  const show = await showsService.lockShow(reservation.showId, transaction);
  if (show.status === ShowStatus.CANCELLED) return { outcome: ConfirmOutcome.SHOW_NOT_SCHEDULED };
  if (reservation.status !== ReservationStatus.ACTIVE) {
    return { outcome: ConfirmOutcome.RESERVATION_ENDED };
  }
  if (show.status !== ShowStatus.SCHEDULED) return { outcome: ConfirmOutcome.SHOW_NOT_SCHEDULED };

  const prices = await reservationsService.getSeatPrices(reservation.id, transaction);
  const seats = await showsService.lockSeatsHeldByReservation(reservation.id, transaction);
  if (
    seats.length === 0 ||
    seats.length !== prices.size ||
    !seats.every((seat) => prices.has(seat.showSeatId))
  ) {
    return { outcome: ConfirmOutcome.SEATS_NOT_HELD };
  }
  const subtotalPaise = [...prices.values()].reduce((sum, price) => sum + price, 0);
  if (subtotalPaise !== payment.subtotalPaise) return { outcome: ConfirmOutcome.AMOUNT_MISMATCH };

  const booking = await insertWithFreshReference('FB', (reference) =>
    bookingsRepository.insertBooking(
      {
        reference,
        reservationId: reservation.id,
        userId: reservation.userId,
        showId: reservation.showId,
        subtotalPaise,
        feePaise: payment.feePaise,
        taxPaise: payment.taxPaise,
        totalPaise: payment.amountPaise,
        currency: payment.currency,
      },
      transaction,
    ),
  );
  await bookingsRepository.insertBookingSeats(
    seats.map((seat) => ({
      bookingId: booking.id,
      showId: reservation.showId,
      showSeatId: seat.showSeatId,
      rowLabel: seat.rowLabel,
      seatNumber: seat.seatNumber,
      category: seat.category,
      pricePaise: prices.get(seat.showSeatId),
    })),
    transaction,
  );
  await showsService.bookSeatsOfReservation(
    { showId: reservation.showId, reservationId: reservation.id, seats },
    transaction,
  );
  await reservationsService.confirmReservation(reservation, transaction);
  await ticketsService.issueTicket(booking.id, transaction);

  await outboxService.addEvent(
    {
      aggregateType: 'booking',
      aggregateId: booking.id,
      eventType: outboxService.OutboxEventType.BOOKING_CONFIRMED,
      payload: {
        bookingId: booking.id,
        reservationId: reservation.id,
        showId: reservation.showId,
      },
    },
    transaction,
  );
  return {
    outcome: ConfirmOutcome.CONFIRMED,
    bookingId: booking.id,
    reference: booking.reference,
  };
}

export function bookingNotFound() {
  return new AppError({
    code: ErrorCodes.BOOKING_NOT_FOUND,
    status: 404,
    message: 'Booking not found',
  });
}

/**
 * For a notification (S10-04): the customer a booking belongs to.
 * @param {string} bookingId
 * @returns {Promise<string>} user id
 */
export async function getBookingOwner(bookingId) {
  const booking = await bookingsRepository.findBooking(bookingId);
  if (!booking) throw bookingNotFound();
  return booking.userId;
}

/**
 * For a notification (S10-05), a scan (S11-03) or an admin (S11-05): a booking with its show and seats, whoever owns it. Never call it
 * for a customer's request; that is getBooking.
 * @param {string} bookingId
 */
export async function describeBooking(bookingId) {
  const booking = await bookingsRepository.findBooking(bookingId);
  if (!booking) throw bookingNotFound();
  const [show, seats] = await Promise.all([
    showsService.describeShow(booking.showId),
    bookingsRepository.findBookingSeats(booking.id),
  ]);
  return { ...booking, show, seats };
}

/**
 * The show's CONFIRMED bookings made before an instant (S10-06).
 * @param {{ showId: string, createdBefore: string }} params createdBefore: database timestamp
 * @returns {Promise<Array<{ id: string, userId: string }>>}
 */
export function findConfirmedBookingsOfShow({ showId, createdBefore }) {
  return bookingsRepository.findConfirmedBookingsOfShow({ showId, createdBefore });
}

/**
 * The caller's bookings, newest first (S11-04), each with what a list shows: the show, the number
 * of seats sold, its payment and, once cancelled, its refund.
 * @param {{ userId: string, page: number, pageSize: number }} params
 */
export async function listBookings({ userId, page, pageSize }) {
  const { rows, count } = await bookingsRepository.findBookingsOfUser(userId, {
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return {
    bookings: rows.map(({ createdAt, startTime, timezone, show, ...booking }) => ({
      ...booking,
      createdAt: createdAt.toISOString(),
      show: {
        ...show,
        startTime: startTime.toISOString(),
        localStart: DateTime.fromJSDate(startTime, { zone: timezone }).toFormat(
          "yyyy-MM-dd'T'HH:mm",
        ),
        timezone,
      },
    })),
    pagination: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) },
  };
}

/**
 * The ticket of the caller's own booking (S11-02), upcoming or long past. Another customer's
 * booking or an unknown id → 404 BOOKING_NOT_FOUND.
 * @param {{ userId: string, bookingId: string }} params
 */
export async function getBookingTicket({ userId, bookingId }) {
  const booking = await bookingsRepository.findBookingOfUser(bookingId, userId);
  if (!booking) throw bookingNotFound();
  return ticketsService.getTicket(booking.id);
}

/**
 * The caller's own booking with its show and seats as sold (S8-09), and until when it can be
 * cancelled (S9-02; null = not any more). Another customer's booking or
 * an unknown id → 404 BOOKING_NOT_FOUND. Nothing is written.
 * @param {{ userId: string, bookingId: string }} params
 */
export async function getBooking({ userId, bookingId }) {
  const booking = await bookingsRepository.findBookingOfUser(bookingId, userId);
  if (!booking) throw bookingNotFound();
  const [show, seats] = await Promise.all([
    showsService.describeShow(booking.showId),
    bookingsRepository.findBookingSeats(booking.id),
  ]);
  const { showId: _showId, createdAt, ...fields } = booking;
  const until = cancellableUntil({ bookingStatus: booking.status, show });
  return {
    ...fields,
    createdAt: createdAt.toISOString(),
    cancellableUntil: until?.toISO() ?? null,
    show,
    seats,
  };
}
