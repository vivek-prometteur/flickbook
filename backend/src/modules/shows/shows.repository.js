import { Show, ShowPrice, ShowSeat } from './show.model.js';

/**
 * Inserts one show. Fails with ExclusionConstraintError (23P01) on an overlap with another
 * non-cancelled show of the screen, and ForeignKeyConstraintError if the movie or screen is gone.
 * @param {{ movieId: string, screenId: string, startTime: Date, endTime: Date,
 *   blockedUntil: Date }} values
 * @param {import('sequelize').Transaction} [transaction]
 */
export function create(values, transaction) {
  return Show.create(values, { transaction });
}

/**
 * Inserts a show's prices in one statement.
 * @param {string} showId
 * @param {Record<string, number>} prices Category → paise.
 * @param {import('sequelize').Transaction} transaction
 */
export function insertPrices(showId, prices, transaction) {
  const rows = Object.entries(prices).map(([category, pricePaise]) => ({
    showId,
    category,
    pricePaise,
  }));
  return ShowPrice.bulkCreate(rows, { transaction });
}

/**
 * Inserts a show's whole seat inventory in one statement (at most 1000 rows, the layout limit).
 * @param {Array<{ showId: string, seatId: string, pricePaise: number }>} rows
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertShowSeats(rows, transaction) {
  await ShowSeat.bulkCreate(rows, { transaction, returning: false });
}

/** @param {string} id */
export function findShowById(id) {
  return Show.findByPk(id);
}

/**
 * Finds a show and locks its row (SELECT ... FOR UPDATE) until the transaction ends.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findShowByIdForUpdate(id, transaction) {
  return Show.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

/**
 * Saves changes to a loaded show. Fails with ExclusionConstraintError (23P01) if new times
 * overlap another non-cancelled show of the screen.
 * @param {Show} show
 * @param {object} changes
 * @param {import('sequelize').Transaction} transaction
 */
export function updateShow(show, changes, transaction) {
  return show.update(changes, { transaction });
}

/**
 * Prices of one show.
 * @param {string} showId
 * @param {import('sequelize').Transaction} [transaction]
 */
export function findPrices(showId, transaction) {
  return ShowPrice.findAll({ where: { showId }, transaction });
}
