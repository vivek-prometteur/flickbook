import { Show, ShowPrice } from './show.model.js';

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
