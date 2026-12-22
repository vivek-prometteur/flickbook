import { randomInt } from 'node:crypto';
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as showsService from '../shows/shows.service.js';
import * as reservationsRepository from './reservations.repository.js';

export {
  ReservationStatus,
  canTransitionReservation,
  checkReservationTransition,
  isFinalReservationStatus,
} from './reservation.model.js';

// Crockford base32: no I, L, O, U, so a reference read aloud or retyped is not misread.
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** "RS-" + 8 random Crockford base32 characters, the same shape as booking references (D18). */
export function newReservationReference() {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += CROCKFORD[randomInt(CROCKFORD.length)];
  return `RS-${code}`;
}

/** Row label order A..Z, then AA..: shorter labels first. */
function bySeatPosition(a, b) {
  return (
    a.rowLabel.length - b.rowLabel.length ||
    a.rowLabel.localeCompare(b.rowLabel) ||
    a.seatNumber - b.seatNumber
  );
}

/**
 * D4: a user may hold at most RESERVATION_MAX_ACTIVE_PER_SHOW live reservations for one show
 * (409 SHOW_RESERVATION_EXISTS, details.reservationId = the oldest, so the client can resume
 * it) and RESERVATION_MAX_ACTIVE_TOTAL overall (409 RESERVATION_LIMIT_REACHED, details.max).
 * @param {Array<{ id: string, showId: string }>} live The user's live reservations.
 * @param {string} showId
 */
function checkActiveLimits(live, showId) {
  const forShow = live.filter((reservation) => reservation.showId === showId);
  if (forShow.length >= env.RESERVATION_MAX_ACTIVE_PER_SHOW) {
    throw new AppError({
      code: ErrorCodes.SHOW_RESERVATION_EXISTS,
      status: 409,
      message: 'You already have seats on hold for this show',
      details: { reservationId: forShow[0].id },
    });
  }
  if (live.length >= env.RESERVATION_MAX_ACTIVE_TOTAL) {
    throw new AppError({
      code: ErrorCodes.RESERVATION_LIMIT_REACHED,
      status: 409,
      message: 'You have too many seat holds open; complete or release one first',
      details: { max: env.RESERVATION_MAX_ACTIVE_TOTAL },
    });
  }
}

function toReservation(reservation, showId, seats) {
  const lines = seats
    .map(({ seatId, rowLabel, seatNumber, category, pricePaise }) => ({
      seatId,
      rowLabel,
      seatNumber,
      category,
      pricePaise,
    }))
    .sort(bySeatPosition);
  return {
    id: reservation.id,
    reference: reservation.reference,
    showId,
    status: reservation.status,
    expiresAt: reservation.expiresAt.toISOString(),
    createdAt: reservation.createdAt.toISOString(),
    seats: lines,
    totalPaise: lines.reduce((sum, seat) => sum + seat.pricePaise, 0),
  };
}

/**
 * Holds seats of a show for a customer (S5-03; spec §8.2, CLAUDE.md §4.2, R2). One short
 * transaction, no external I/O inside:
 * 0. per-user advisory lock, then the D4 limits on the user's live holds (S5-04);
 * 1. show row FOR SHARE; it must exist, have a live movie and be bookable now;
 * 2. the requested show_seats FOR UPDATE in seat_id order; every one must be on sale and
 *    AVAILABLE, else the whole request fails and nothing is held;
 * 3. insert the ACTIVE reservation (expires D1 minutes after the transaction start), its seat
 *    lines with the price snapshot (R10), and mark the seats RESERVED by it.
 * Prices come from show_seats, never from the client. Concurrent requests for the same seat
 * queue on its row lock; the first to commit wins, the others then see RESERVED → 409.
 * D3 (seat count) is checked by the request schema and the rate limit by the route (S5-04).
 * Not yet here: idempotency (S5-05), lock_timeout and retries (S5-06),
 * reclaiming expired holds (S5-08), expiry jobs and seat events (Sprint 6+).
 * @param {{ userId: string, showId: string, seatIds: string[] }} params
 */
export async function createReservation({ userId, showId, seatIds }) {
  return sequelize.transaction(async (transaction) => {
    await reservationsRepository.lockUserReservations(userId, transaction);
    checkActiveLimits(
      await reservationsRepository.findLiveReservationsOfUser(userId, transaction),
      showId,
    );
    await showsService.lockShowForReservation(showId, transaction);
    const seats = await showsService.lockSeatsForReservation(showId, seatIds, transaction);
    const reservation = await reservationsRepository.insertReservation(
      {
        reference: newReservationReference(),
        userId,
        showId,
        holdMinutes: env.RESERVATION_HOLD_MINUTES,
      },
      transaction,
    );
    await reservationsRepository.insertReservationSeats(
      seats.map((seat) => ({
        reservationId: reservation.id,
        showSeatId: seat.showSeatId,
        showId,
        pricePaise: seat.pricePaise,
      })),
      transaction,
    );
    await showsService.claimSeatsForReservation(
      seats.map((seat) => seat.showSeatId),
      reservation.id,
      transaction,
    );
    return toReservation(reservation, showId, seats);
  });
}
