import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { ReservationSeat } from './reservation.model.js';

/**
 * Inserts an ACTIVE reservation that expires holdMinutes after the transaction's start
 * (database clock, so created_at and expires_at share one clock). If the reference is already
 * taken nothing is inserted and undefined is returned (the caller draws a new one); the
 * transaction stays usable.
 * @param {{ reference: string, userId: string, showId: string, holdMinutes: number }} values
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, reference: string, status: string, expiresAt: Date,
 *   createdAt: Date } | undefined>}
 */
export async function insertReservation({ reference, userId, showId, holdMinutes }, transaction) {
  const [row] = await sequelize.query(
    `
    INSERT INTO reservations (reference, user_id, show_id, expires_at)
    VALUES (:reference, :userId, :showId, now() + make_interval(mins => :holdMinutes))
    ON CONFLICT (reference) DO NOTHING
    RETURNING id, reference, status, expires_at AS "expiresAt", created_at AS "createdAt"
    `,
    {
      replacements: { reference, userId, showId, holdMinutes },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return row;
}

/**
 * Inserts a reservation's seat lines with their price snapshots, in one statement.
 * @param {Array<{ reservationId: string, showSeatId: string, showId: string,
 *   pricePaise: number }>} rows
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertReservationSeats(rows, transaction) {
  await ReservationSeat.bulkCreate(rows, { transaction, returning: false });
}

/**
 * Takes a transaction-scoped advisory lock for the user's reservations, so two hold requests of
 * the same user run one after the other and the D4 count cannot be passed twice. Different
 * users never wait for each other. Taken first in the reservation transaction (before the show
 * and seat locks); released at commit or rollback.
 * @param {string} userId
 * @param {import('sequelize').Transaction} transaction
 */
export async function lockUserReservations(userId, transaction) {
  await sequelize.query(`SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))`, {
    replacements: { key: `reservations:user:${userId}` },
    type: QueryTypes.SELECT,
    transaction,
  });
}

/**
 * One reservation of a user, with whether it is past expires_at by the database clock. Another
 * user's reservation is not found, the same as an unknown id (owner only).
 * @param {string} reservationId
 * @param {string} userId
 * @param {{ transaction?: import('sequelize').Transaction, forUpdate?: boolean }} [options]
 *   forUpdate locks the row (needs a transaction).
 * @returns {Promise<{ id: string, reference: string, showId: string, status: string,
 *   expiresAt: Date, createdAt: Date, pastExpiry: boolean, msUntilExpiry: number } | undefined>}
 */
export async function findReservationOfUser(
  reservationId,
  userId,
  { transaction, forUpdate = false } = {},
) {
  const [row] = await sequelize.query(
    `
    SELECT id, reference, show_id AS "showId", status, expires_at AS "expiresAt",
           created_at AS "createdAt", (expires_at <= now()) AS "pastExpiry",
           GREATEST(0, floor(EXTRACT(EPOCH FROM (expires_at - now())) * 1000))::int
             AS "msUntilExpiry"
    FROM reservations
    WHERE id = :reservationId AND user_id = :userId
    ${forUpdate ? 'FOR UPDATE' : ''}
    `,
    { replacements: { reservationId, userId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Locks a reservation row FOR UPDATE for a background job (S6-03) or a payment confirmation
 * (S8-02), whoever owns it, with its expiry judged by the database clock: `pastExpiry`, and `msUntilExpiry` (0 once past).
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, userId: string, showId: string, status: string,
 *   pastExpiry: boolean, msUntilExpiry: number } | undefined>}
 */
export async function lockReservationById(reservationId, transaction) {
  const [row] = await sequelize.query(
    `
    SELECT id, user_id AS "userId", show_id AS "showId", status,
           (expires_at <= now()) AS "pastExpiry",
           GREATEST(0, ceil(EXTRACT(EPOCH FROM (expires_at - now())) * 1000))::int
             AS "msUntilExpiry"
    FROM reservations
    WHERE id = :reservationId
    FOR UPDATE
    `,
    { replacements: { reservationId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Locks up to `limit` ACTIVE reservations past expires_at (database clock), oldest expiry first,
 * FOR UPDATE SKIP LOCKED (S6-04 sweeper): a row another transaction holds (a DELETE, an expiry
 * job, another sweeper) is skipped, never waited for; whoever has it ends the hold, or the next
 * sweep picks it up. Uses `reservations_status_expires_idx`.
 * @param {number} limit
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<string[]>} Locked reservation ids.
 */
export async function lockDueReservations(limit, transaction) {
  const rows = await sequelize.query(
    `
    SELECT id FROM reservations
    WHERE status = 'ACTIVE' AND expires_at <= now()
    ORDER BY expires_at, id
    LIMIT :limit
    FOR UPDATE SKIP LOCKED
    `,
    { replacements: { limit }, type: QueryTypes.SELECT, transaction },
  );
  return rows.map((row) => row.id);
}

/**
 * Locks up to `limit` live holds on CANCELLED shows FOR UPDATE SKIP LOCKED (S9-05). Read-only join
 * of shows for the status.
 * @param {number} limit
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<string[]>} Locked reservation ids.
 */
export async function lockHoldsOfCancelledShows(limit, transaction) {
  const rows = await sequelize.query(
    `
    SELECT r.id FROM reservations r JOIN shows s ON s.id = r.show_id
    WHERE r.status = 'ACTIVE' AND r.expires_at > now() AND s.status = 'CANCELLED'
    ORDER BY r.id
    LIMIT :limit
    FOR UPDATE OF r SKIP LOCKED
    `,
    { replacements: { limit }, type: QueryTypes.SELECT, transaction },
  );
  return rows.map((row) => row.id);
}

/**
 * Sets locked ACTIVE reservations to a new status at once. The caller has locked the rows and
 * checked the transition; the ACTIVE condition is a guard.
 * @param {string[]} reservationIds
 * @param {string} status
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Rows changed.
 */
export async function updateActiveReservationsStatus(reservationIds, status, transaction) {
  const [, rowCount] = await sequelize.query(
    `
    UPDATE reservations SET status = :status, updated_at = now()
    WHERE id IN (:reservationIds) AND status = 'ACTIVE'
    `,
    { replacements: { reservationIds, status }, type: QueryTypes.UPDATE, transaction },
  );
  return rowCount;
}

/**
 * A reservation's seat lines with their price snapshots.
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} [transaction]
 * @returns {Promise<Array<{ showSeatId: string, pricePaise: number }>>}
 */
export function findReservationSeats(reservationId, transaction) {
  return sequelize.query(
    `
    SELECT show_seat_id AS "showSeatId", price_paise AS "pricePaise"
    FROM reservation_seats
    WHERE reservation_id = :reservationId
    `,
    { replacements: { reservationId }, type: QueryTypes.SELECT, transaction },
  );
}

/**
 * Writes a reservation's new status. The caller has locked the row and checked the transition.
 * @param {string} reservationId
 * @param {string} status
 * @param {import('sequelize').Transaction} transaction
 */
export async function updateReservationStatus(reservationId, status, transaction) {
  await sequelize.query(
    `UPDATE reservations SET status = :status, updated_at = now() WHERE id = :reservationId`,
    { replacements: { reservationId, status }, type: QueryTypes.UPDATE, transaction },
  );
}

/**
 * The user's holds that still count: ACTIVE and not past expires_at at the transaction's clock
 * (an ACTIVE row past its expiry is already expired, R2, even before the sweeper runs).
 * @param {string} userId
 * @param {import('sequelize').Transaction} [transaction]
 * @returns {Promise<Array<{ id: string, showId: string }>>}
 */
export function findLiveReservationsOfUser(userId, transaction) {
  return sequelize.query(
    `
    SELECT id, show_id AS "showId" FROM reservations
    WHERE user_id = :userId AND status = 'ACTIVE' AND expires_at > now()
    ORDER BY created_at
    `,
    { replacements: { userId }, type: QueryTypes.SELECT, transaction },
  );
}
