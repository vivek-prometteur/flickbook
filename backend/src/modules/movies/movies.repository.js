import { Movie } from './movie.model.js';

/**
 * @param {object} values Already validated and normalized.
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function create(values, { transaction } = {}) {
  return Movie.create(values, { transaction });
}

/**
 * @param {string} id
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function findById(id, { transaction } = {}) {
  return Movie.findByPk(id, { transaction });
}

/**
 * Finds a movie and locks the row (SELECT ... FOR UPDATE) until the transaction ends, so an
 * edit and an archive of the same movie run one after the other.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findByIdForUpdate(id, transaction) {
  return Movie.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

/**
 * Updates the given columns of a locked movie and returns it with the new values.
 * @param {Movie} movie Instance loaded with findByIdForUpdate in the same transaction.
 * @param {object} changes
 * @param {import('sequelize').Transaction} transaction
 */
export function update(movie, changes, transaction) {
  return movie.update(changes, { transaction });
}
