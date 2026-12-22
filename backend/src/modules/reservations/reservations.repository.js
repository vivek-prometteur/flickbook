import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { ReservationSeat } from './reservation.model.js';

/**
 * Inserts an ACTIVE reservation that expires holdMinutes after the transaction's start
 * (database clock, so created_at and expires_at share one clock). Fails with
 * UniqueConstraintError on reservations_reference_uq if the reference is taken.
 * @param {{ reference: string, userId: string, showId: string, holdMinutes: number }} values
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, reference: string, status: string, expiresAt: Date,
 *   createdAt: Date }>}
 */
export async function insertReservation({ reference, userId, showId, holdMinutes }, transaction) {
  const [row] = await sequelize.query(
    `
    INSERT INTO reservations (reference, user_id, show_id, expires_at)
    VALUES (:reference, :userId, :showId, now() + make_interval(mins => :holdMinutes))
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
