import { Theatre } from './theatre.model.js';

/** @param {{ cityId: string, name: string, address: string, timezone: string }} values */
export function create(values) {
  return Theatre.create(values);
}

/**
 * Theatres of one city by name (served by the (city_id, lower(name)) unique index).
 * @param {string} cityId
 */
export function findByCity(cityId) {
  return Theatre.findAll({ where: { cityId }, order: [['name', 'ASC']] });
}

/** @param {string} id */
export function findById(id) {
  return Theatre.findByPk(id);
}

/**
 * Finds a theatre and locks the row (SELECT ... FOR UPDATE) until the transaction ends.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findByIdForUpdate(id, transaction) {
  return Theatre.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

/**
 * @param {Theatre} theatre Instance loaded in the same transaction.
 * @param {object} changes
 * @param {import('sequelize').Transaction} transaction
 */
export function update(theatre, changes, transaction) {
  return theatre.update(changes, { transaction });
}

/**
 * Deletes the row. Fails with ForeignKeyConstraintError while anything references it
 * (screens from S3-03).
 * @param {Theatre} theatre
 * @param {import('sequelize').Transaction} transaction
 */
export function destroy(theatre, transaction) {
  return theatre.destroy({ transaction });
}
