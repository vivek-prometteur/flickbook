import { randomInt } from 'node:crypto';
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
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

const REFERENCE_ATTEMPTS = 3;

/**
 * Inserts the reservation with a fresh random reference, drawing a new one if it is already
 * taken (ON CONFLICT DO NOTHING, so a collision never aborts the transaction). 32^8 values make
 * even one collision very unlikely; three in a row means something is wrong.
 */
async function insertWithFreshReference(values, transaction) {
  for (let i = 0; i < REFERENCE_ATTEMPTS; i += 1) {
    const row = await reservationsRepository.insertReservation(
      { ...values, reference: newReservationReference() },
      transaction,
    );
    if (row) return row;
  }
  throw new Error(`No free reservation reference after ${REFERENCE_ATTEMPTS} attempts`);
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
 * D3 (seat count) is checked by the request schema, the rate limit by the route (S5-04) and
 * retries of the same request by the idempotency middleware (S5-05).
 * Lock handling (S5-06): every lock wait is capped by DB_LOCK_TIMEOUT_MS (SET LOCAL
 * lock_timeout, the first statement); a deadlock (40P01) or lock timeout (55P03) rolls the
 * transaction back and the whole of it runs again, at most DB_LOCK_RETRY_MAX times with jitter,
 * then 503 RESOURCE_BUSY. Business refusals (404/409) are never retried.
 * Not yet here: reclaiming expired holds (S5-08), expiry jobs and seat events (Sprint 6+).
 * @param {{ userId: string, showId: string, seatIds: string[] }} params
 */
export async function createReservation({ userId, showId, seatIds }) {
  return withLockRetry(() => holdSeats({ userId, showId, seatIds }), {
    label: 'reservations:create',
    retries: env.DB_LOCK_RETRY_MAX,
    baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
  });
}

/** One attempt of createReservation: a single transaction. */
function holdSeats({ userId, showId, seatIds }) {
  return sequelize.transaction(async (transaction) => {
    await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
    await reservationsRepository.lockUserReservations(userId, transaction);
    checkActiveLimits(
      await reservationsRepository.findLiveReservationsOfUser(userId, transaction),
      showId,
    );
    await showsService.lockShowForReservation(showId, transaction);
    const seats = await showsService.lockSeatsForReservation(showId, seatIds, transaction);
    const reservation = await insertWithFreshReference(
      { userId, showId, holdMinutes: env.RESERVATION_HOLD_MINUTES },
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
