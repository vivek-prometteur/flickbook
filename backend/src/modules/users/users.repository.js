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

/** @param {{ email: string, passwordHash: string, fullName: string, role?: string }} values */
export function create(values) {
  return User.create(values);
}
