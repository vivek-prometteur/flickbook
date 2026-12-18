import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { Screen, Seat } from './screen.model.js';

/**
 * @param {{ theatreId: string, name: string }} values
 * @param {import('sequelize').Transaction} transaction
 */
export function createScreen(values, transaction) {
  return Screen.create(values, { transaction });
}

/**
 * Inserts all seats of one layout in a single INSERT statement.
 * @param {object[]} seats Expanded seat rows (see expandLayout).
 * @param {import('sequelize').Transaction} transaction
 */
export function insertSeats(seats, transaction) {
  return Seat.bulkCreate(seats, { transaction });
}

/** @param {string} id */
export function findScreenById(id) {
  return Screen.findByPk(id);
}

/**
 * Finds a screen and locks the row (SELECT ... FOR UPDATE) until the transaction ends.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findScreenByIdForUpdate(id, transaction) {
  return Screen.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

/**
 * Finds a screen and takes a share lock (SELECT ... FOR SHARE) until the transaction ends: other
 * share locks pass, FOR UPDATE (layout replace) waits.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findScreenByIdForShare(id, transaction) {
  return Screen.findByPk(id, { transaction, lock: transaction.LOCK.SHARE });
}

/**
 * Seats of one layout version, in drawing order.
 * @param {string} screenId
 * @param {number} layoutVersion
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function findSeats(screenId, layoutVersion, { transaction } = {}) {
  return Seat.findAll({
    where: { screenId, layoutVersion },
    transaction,
    order: [
      ['gridRow', 'ASC'],
      ['gridCol', 'ASC'],
    ],
  });
}

/**
 * Screens of a theatre with the capacity of their current layout (seats not disabled), in one
 * query.
 * @param {string} theatreId
 */
export async function listByTheatreWithCapacity(theatreId) {
  const rows = await sequelize.query(
    `SELECT s.id, s.theatre_id, s.name, s.layout_version, s.created_at, s.updated_at,
            count(se.id) FILTER (WHERE NOT se.is_disabled)::int AS capacity
       FROM screens s
       LEFT JOIN seats se ON se.screen_id = s.id AND se.layout_version = s.layout_version
      WHERE s.theatre_id = :theatreId
      GROUP BY s.id
      ORDER BY lower(s.name)`,
    { replacements: { theatreId }, type: QueryTypes.SELECT },
  );
  return rows.map((row) => ({
    id: row.id,
    theatreId: row.theatre_id,
    name: row.name,
    layoutVersion: row.layout_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    capacity: row.capacity,
  }));
}

/**
 * @param {Screen} screen Instance loaded in the same transaction.
 * @param {object} changes
 * @param {import('sequelize').Transaction} transaction
 */
export function updateScreen(screen, changes, transaction) {
  return screen.update(changes, { transaction });
}

/**
 * Deletes the screen; its seats go with it (ON DELETE CASCADE). Fails with
 * ForeignKeyConstraintError once shows reference the screen or its seats (S4).
 * @param {Screen} screen
 * @param {import('sequelize').Transaction} transaction
 */
export function destroyScreen(screen, transaction) {
  return screen.destroy({ transaction });
}
