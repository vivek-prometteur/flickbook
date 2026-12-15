import { User } from './user.model.js';

/** @param {string} email Already normalized (trimmed, lowercase). */
export function findByEmail(email) {
  return User.findOne({ where: { email } });
}

/**
 * @param {string} id
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function findById(id, { transaction } = {}) {
  return User.findByPk(id, { transaction });
}

/**
 * Finds a user and locks the row (SELECT ... FOR UPDATE) until the transaction ends, so two
 * concurrent changes to the same user run one after the other.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findByIdForUpdate(id, transaction) {
  return User.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

/**
 * @param {string} id
 * @param {string} role
 * @param {import('sequelize').Transaction} transaction
 */
export function updateRole(id, role, transaction) {
  return User.update({ role }, { where: { id }, transaction });
}

/** @param {{ email: string, passwordHash: string, fullName: string, role?: string }} values */
export function create(values) {
  return User.create(values);
}
