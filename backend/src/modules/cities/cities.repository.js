import { City } from './city.model.js';

/** @param {{ name: string, state: string }} values */
export function create(values) {
  return City.create(values);
}

/** Every city, alphabetical. The list is small, so it is not paginated. */
export function findAll() {
  return City.findAll({
    order: [
      ['name', 'ASC'],
      ['state', 'ASC'],
    ],
  });
}

/**
 * Finds a city and locks the row (SELECT ... FOR UPDATE) until the transaction ends.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findByIdForUpdate(id, transaction) {
  return City.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

/**
 * @param {City} city Instance loaded in the same transaction.
 * @param {object} changes
 * @param {import('sequelize').Transaction} transaction
 */
export function update(city, changes, transaction) {
  return city.update(changes, { transaction });
}

/**
 * Deletes the row. Fails with ForeignKeyConstraintError while theatres reference it.
 * @param {City} city
 * @param {import('sequelize').Transaction} transaction
 */
export function destroy(city, transaction) {
  return city.destroy({ transaction });
}
