import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import { insertWithFreshReference } from '../../shared/utils/referenceCode.js';
import * as showsService from '../shows/shows.service.js';
import * as reservationsRepository from './reservations.repository.js';
import { ReservationStatus, checkReservationTransition } from './reservation.model.js';
import { scheduleReservationExpiry } from './reservationExpiry.js';

export {
  ReservationStatus,
  canTransitionReservation,
  checkReservationTransition,
  isFinalReservationStatus,
} from './reservation.model.js';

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

/**
 * Status as the client should see it (S5-08, R2): an ACTIVE hold past expires_at (by the
 * database clock, `pastExpiry`) is already EXPIRED, even before the sweeper writes it.
 */
function visibleStatus({ status, pastExpiry }) {
  return status === ReservationStatus.ACTIVE && pastExpiry ? ReservationStatus.EXPIRED : status;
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
    status: visibleStatus(reservation),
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
 * Request-time expiry (S5-08, R2): a seat still RESERVED by a hold past its expires_at counts as
 * free and moves to the new hold; the old reservation row is not locked (lock order), and stays
 * ACTIVE-but-expired until DELETE or the sweeper marks it EXPIRED.
 * After commit (S6-02): the hold's expiry job is scheduled for expires_at. Best effort: if the
 * queue is down the hold still stands and the request succeeds (see scheduleReservationExpiry).
 * The shows module writes the seat events of holds and releases (S10-02).
 * @param {{ userId: string, showId: string, seatIds: string[] }} params
 */
export async function createReservation({ userId, showId, seatIds }) {
  const reservation = await withLockRetry(() => holdSeats({ userId, showId, seatIds }), {
    label: 'reservations:create',
    retries: env.DB_LOCK_RETRY_MAX,
    baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
  });
  // Outside the transaction: never hold row locks across external I/O (CLAUDE.md §4.3).
  await scheduleReservationExpiry(reservation);
  return reservation;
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
    const reservation = await insertWithFreshReference('RS', (reference) =>
      reservationsRepository.insertReservation(
        { reference, userId, showId, holdMinutes: env.RESERVATION_HOLD_MINUTES },
        transaction,
      ),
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
      { showId, reservationId: reservation.id, seats },
      transaction,
    );
    return toReservation(reservation, showId, seats);
  });
}

function reservationNotFound() {
  return new AppError({
    code: ErrorCodes.RESERVATION_NOT_FOUND,
    status: 404,
    message: 'Reservation not found',
  });
}

/**
 * The caller's own reservation (S5-07), in the same shape as createReservation returns. Another
 * user's reservation is 404 RESERVATION_NOT_FOUND, like an unknown id, so ids cannot be probed.
 * An ACTIVE hold past expires_at is reported EXPIRED (S5-08); nothing is written.
 * Seat lines whose show seat was removed by a layout rebuild (only possible after the hold
 * ended, S5-01) are not listed.
 * @param {{ userId: string, reservationId: string }} params
 */
export async function getReservation({ userId, reservationId }) {
  const reservation = await reservationsRepository.findReservationOfUser(reservationId, userId);
  if (!reservation) throw reservationNotFound();
  const lines = await reservationsRepository.findReservationSeats(reservation.id);
  const labels = await showsService.describeShowSeats(lines.map((line) => line.showSeatId));
  const seats = lines
    .filter((line) => labels.has(line.showSeatId))
    .map((line) => ({ ...labels.get(line.showSeatId), pricePaise: line.pricePaise }));
  return toReservation(reservation, reservation.showId, seats);
}

/**
 * The caller's live holds for one show, oldest first (D4: normally at most one), in the shape of
 * getReservation: how a client finds its hold again after a reload or a new sign-in. An unknown
 * show has none. Nothing is written or locked.
 * @param {{ userId: string, showId: string }} params
 */
export async function listLiveReservations({ userId, showId }) {
  const live = await reservationsRepository.findLiveReservationsOfUser(userId);
  const reservations = await Promise.all(
    live
      .filter((reservation) => reservation.showId === showId)
      .map(({ id }) => getReservation({ userId, reservationId: id })),
  );
  // One may have ended between the two reads.
  return reservations.filter(({ status }) => status === ReservationStatus.ACTIVE);
}

/**
 * For the payments module (S7-03): locks the caller's reservation row FOR UPDATE inside the
 * caller's transaction and returns what a payment needs. Owner only: another user's reservation
 * or an unknown id → 404 RESERVATION_NOT_FOUND. Nothing is written.
 * Lock order: the reservation row is the first lock of a payment transaction (before any
 * payments row), the same row DELETE, expiry and the sweeper lock first, so they serialize.
 * @param {{ userId: string, reservationId: string }} params
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, status: string, msUntilExpiry: number, seatCount: number,
 *   subtotalPaise: number }>} status as the client sees it (ACTIVE past expiry → EXPIRED);
 *   subtotal from the seat lines' price snapshots (R10).
 */
export async function lockReservationForPayment({ userId, reservationId }, transaction) {
  const reservation = await reservationsRepository.findReservationOfUser(reservationId, userId, {
    transaction,
    forUpdate: true,
  });
  if (!reservation) throw reservationNotFound();
  const lines = await reservationsRepository.findReservationSeats(reservation.id, transaction);
  return {
    id: reservation.id,
    status: visibleStatus(reservation),
    msUntilExpiry: reservation.msUntilExpiry,
    seatCount: lines.length,
    subtotalPaise: lines.reduce((sum, line) => sum + line.pricePaise, 0),
  };
}

/**
 * For payment confirmation (S8-02): locks the reservation row FOR UPDATE, whoever owns it, inside
 * the caller's transaction. Take it before the payments row (see lockReservationForPayment).
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, userId: string, showId: string, status: string }>} status as
 *   the client sees it (ACTIVE past expiry → EXPIRED).
 */
export async function lockReservationForConfirmation(reservationId, transaction) {
  const reservation = await reservationsRepository.lockReservationById(reservationId, transaction);
  if (!reservation) throw reservationNotFound();
  return {
    id: reservation.id,
    userId: reservation.userId,
    showId: reservation.showId,
    status: visibleStatus(reservation),
  };
}

/**
 * The reservation's seat price snapshots (R10), keyed by show seat id.
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Map<string, number>>}
 */
export async function getSeatPrices(reservationId, transaction) {
  const lines = await reservationsRepository.findReservationSeats(reservationId, transaction);
  return new Map(lines.map((line) => [line.showSeatId, line.pricePaise]));
}

/**
 * ACTIVE → CONFIRMED for a reservation locked by lockReservationForConfirmation, in the same
 * transaction that creates its booking and marks its seats BOOKED (S8-02). Final: a delayed
 * expiry job, the sweeper or a DELETE then changes nothing.
 * @param {{ id: string, status: string }} reservation
 * @param {import('sequelize').Transaction} transaction
 */
export async function confirmReservation(reservation, transaction) {
  checkReservationTransition(reservation.status, ReservationStatus.CONFIRMED);
  await reservationsRepository.updateReservationStatus(
    reservation.id,
    ReservationStatus.CONFIRMED,
    transaction,
  );
}

/**
 * Releases the caller's hold (S5-07, spec §8 rule 4: owner only). Idempotent. One short
 * transaction with the S5-06 lock timeout and retries; lock order user → reservation row → its
 * seats (seat_id order), compatible with createReservation (user → show → seats):
 * - ACTIVE before expires_at → CANCELLED, its seats back to AVAILABLE;
 * - ACTIVE past expires_at → EXPIRED (R2: it already is, the sweeper just has not run), seats
 *   released the same way;
 * - CANCELLED or EXPIRED → nothing to do (the hold already ended and its seats were released);
 * - CONFIRMED → 409 RESERVATION_STATE_CONFLICT (a booking is not cancelled here; 12.5.10 is out
 *   of scope);
 * - not the caller's, or unknown → 404 RESERVATION_NOT_FOUND.
 * @param {{ userId: string, reservationId: string }} params
 */
export async function releaseReservation({ userId, reservationId }) {
  await withLockRetry(() => releaseHold({ userId, reservationId }), {
    label: 'reservations:release',
    retries: env.DB_LOCK_RETRY_MAX,
    baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
  });
}

/** What expireReservation did; also the expiry job's return value. */
export const ExpiryOutcome = Object.freeze({
  EXPIRED: 'EXPIRED',
  // Already CANCELLED, EXPIRED or CONFIRMED: someone else ended it first. Nothing changed.
  NOT_ACTIVE: 'NOT_ACTIVE',
  // Still ACTIVE before expires_at by the database clock (the job woke early). Nothing changed.
  NOT_DUE: 'NOT_DUE',
  NOT_FOUND: 'NOT_FOUND',
});

/**
 * Expires one hold for the background expiry job (S6-03; spec §8, R2). Idempotent: running it
 * again, or after a cancel, confirmation or the sweeper, changes nothing. One short
 * transaction with the S5-06 lock timeout and retries:
 * 1. lock the reservation row FOR UPDATE (any owner); unknown → NOT_FOUND;
 * 2. not ACTIVE → NOT_ACTIVE; ACTIVE but not past expires_at (database clock) → NOT_DUE with
 *    the time left, so the job can wait again;
 * 3. ACTIVE → EXPIRED (state machine), and only the seats still RESERVED by this reservation go
 *    back on sale. A seat a newer hold already took over (request-time expiry, S5-08) now
 *    carries that hold's id and is not touched.
 * Lock order reservation row → its seats (seat_id order), the same as releaseReservation after
 * its user lock, and create never locks an old reservation row, so no lock cycle is possible.
 * @param {string} reservationId
 * @returns {Promise<{ outcome: string, status?: string, seatsReleased?: number,
 *   msUntilExpiry?: number }>}
 */
export async function expireReservation(reservationId) {
  return withLockRetry(() => expireHold(reservationId), {
    label: 'reservations:expire',
    retries: env.DB_LOCK_RETRY_MAX,
    baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
  });
}

/** One attempt of expireReservation: a single transaction. */
function expireHold(reservationId) {
  return sequelize.transaction(async (transaction) => {
    await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
    const reservation = await reservationsRepository.lockReservationById(
      reservationId,
      transaction,
    );
    if (!reservation) return { outcome: ExpiryOutcome.NOT_FOUND };
    // Checked before the state machine, which throws 409 for CANCELLED/CONFIRMED → EXPIRED:
    // for a job that is a normal outcome, not an error to retry.
    if (reservation.status !== ReservationStatus.ACTIVE) {
      return { outcome: ExpiryOutcome.NOT_ACTIVE, status: reservation.status };
    }
    if (!reservation.pastExpiry) {
      return { outcome: ExpiryOutcome.NOT_DUE, msUntilExpiry: reservation.msUntilExpiry };
    }
    checkReservationTransition(reservation.status, ReservationStatus.EXPIRED);
    const seatsReleased = await showsService.releaseSeatsOfReservation(reservation.id, transaction);
    await reservationsRepository.updateReservationStatus(
      reservation.id,
      ReservationStatus.EXPIRED,
      transaction,
    );
    return { outcome: ExpiryOutcome.EXPIRED, seatsReleased };
  });
}

/**
 * Expiry sweeper (S6-04, R6): the backstop for expiry jobs that were never enqueued (Redis
 * down, S6-06), lost or failed. Expires every ACTIVE hold past expires_at, in batches of at
 * most RESERVATION_SWEEP_BATCH_SIZE (≤ 500), each its own short transaction with the S5-06 lock
 * timeout and retries:
 * 1. lock the batch's reservation rows FOR UPDATE SKIP LOCKED (oldest expiry first); a row
 *    someone else holds is skipped, not waited for (they end it, or the next sweep does);
 * 2. release only the seats still RESERVED by those holds (show, then seat_id order);
 * 3. set them all EXPIRED (ACTIVE → EXPIRED, state machine).
 * Same lock order as expireReservation (reservation rows → seats), so it never deadlocks with
 * it, a DELETE or a new hold. Idempotent: a hold already ended is not selected. Stops after a
 * short batch or RESERVATION_SWEEP_MAX_BATCHES (the next run, a minute later, continues).
 * @returns {Promise<{ expired: number, seatsReleased: number, batches: number }>}
 */
export async function sweepExpiredReservations() {
  const batchSize = env.RESERVATION_SWEEP_BATCH_SIZE;
  const totals = { expired: 0, seatsReleased: 0, batches: 0 };
  checkReservationTransition(ReservationStatus.ACTIVE, ReservationStatus.EXPIRED);
  while (totals.batches < env.RESERVATION_SWEEP_MAX_BATCHES) {
    const batch = await withLockRetry(() => sweepBatch(batchSize), {
      label: 'reservations:sweep',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    });
    totals.batches += 1;
    totals.expired += batch.expired;
    totals.seatsReleased += batch.seatsReleased;
    if (batch.selected < batchSize) break;
  }
  return totals;
}

// Holds released per transaction by cancelHoldsOfCancelledShows; a full batch means look again.
const CANCELLED_SHOW_BATCH_SIZE = 100;
const CANCELLED_SHOW_MAX_BATCHES = 20;

/**
 * Ends every live hold on a CANCELLED show (S9-05): ACTIVE → CANCELLED, seats released, in
 * batches, each one short transaction with the sweeper's lock order (reservation rows → seats).
 * Holds past expires_at are left to the sweeper; a row someone else holds is skipped until the
 * next run. Idempotent: a hold already ended is not selected.
 * @returns {Promise<number>} Holds ended.
 */
export async function cancelHoldsOfCancelledShows() {
  checkReservationTransition(ReservationStatus.ACTIVE, ReservationStatus.CANCELLED);
  let total = 0;
  for (let batch = 0; batch < CANCELLED_SHOW_MAX_BATCHES; batch += 1) {
    const ended = await withLockRetry(
      () =>
        sequelize.transaction(async (transaction) => {
          await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
          const ids = await reservationsRepository.lockHoldsOfCancelledShows(
            CANCELLED_SHOW_BATCH_SIZE,
            transaction,
          );
          if (ids.length === 0) return 0;
          await showsService.releaseSeatsOfReservations(ids, transaction);
          return reservationsRepository.updateActiveReservationsStatus(
            ids,
            ReservationStatus.CANCELLED,
            transaction,
          );
        }),
      {
        label: 'reservations:cancel-of-show',
        retries: env.DB_LOCK_RETRY_MAX,
        baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
      },
    );
    total += ended;
    if (ended < CANCELLED_SHOW_BATCH_SIZE) break;
  }
  return total;
}

/** One batch of sweepExpiredReservations: a single transaction. */
function sweepBatch(limit) {
  return sequelize.transaction(async (transaction) => {
    await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
    const ids = await reservationsRepository.lockDueReservations(limit, transaction);
    if (ids.length === 0) return { selected: 0, expired: 0, seatsReleased: 0 };
    const seatsReleased = await showsService.releaseSeatsOfReservations(ids, transaction);
    const expired = await reservationsRepository.updateActiveReservationsStatus(
      ids,
      ReservationStatus.EXPIRED,
      transaction,
    );
    // Cannot happen while the rows stay locked; if it does, roll back rather than expire part.
    if (expired !== ids.length) {
      throw new Error(`Sweep expired ${expired} of ${ids.length} locked reservations`);
    }
    return { selected: ids.length, expired, seatsReleased };
  });
}

/** One attempt of releaseReservation: a single transaction. */
function releaseHold({ userId, reservationId }) {
  return sequelize.transaction(async (transaction) => {
    await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
    await reservationsRepository.lockUserReservations(userId, transaction);
    const reservation = await reservationsRepository.findReservationOfUser(reservationId, userId, {
      transaction,
      forUpdate: true,
    });
    if (!reservation) throw reservationNotFound();
    if (reservation.status === ReservationStatus.EXPIRED) return;
    const target =
      reservation.status === ReservationStatus.ACTIVE && reservation.pastExpiry
        ? ReservationStatus.EXPIRED
        : ReservationStatus.CANCELLED;
    if (!checkReservationTransition(reservation.status, target)) return;
    await showsService.releaseSeatsOfReservation(reservation.id, transaction);
    await reservationsRepository.updateReservationStatus(reservation.id, target, transaction);
  });
}
