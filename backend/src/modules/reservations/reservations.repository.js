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
 * The user's holds that still count: ACTIVE and not past expires_at at the transaction's clock
 * (an ACTIVE row past its expiry is already expired, R2, even before the sweeper runs).
 * @param {string} userId
 * @param {import('sequelize').Transaction} transaction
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
