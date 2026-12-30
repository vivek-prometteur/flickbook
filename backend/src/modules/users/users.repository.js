import { User } from './user.model.js';

// A deleted account (S11-07) is not found by any of these: it cannot sign in, refresh, be
// emailed or get a role.

/** @param {string} email Already normalized (trimmed, lowercase). */
export function findByEmail(email) {
  return User.findOne({ where: { email, deletedAt: null } });
}

/**
 * @param {string} id
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function findById(id, { transaction } = {}) {
  return User.findOne({ where: { id, deletedAt: null }, transaction });
}

/**
 * Finds a user and locks the row (SELECT ... FOR UPDATE) until the transaction ends, so two
 * concurrent changes to the same user run one after the other.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findByIdForUpdate(id, transaction) {
  return User.findOne({
    where: { id, deletedAt: null },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
}

/**
 * @param {string} id
 * @param {{ role: string, theatreId: string | null }} values
 * @param {import('sequelize').Transaction} transaction
 */
export function updateRole(id, { role, theatreId }, transaction) {
  return User.update({ role, theatreId }, { where: { id }, transaction });
}

/**
 * Removes the personal data of an account and marks it deleted (D14). The placeholders are the
 * ones CHECK users_deleted_chk demands; the password hash matches no password.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function anonymize(id, transaction) {
  return User.update(
    {
      email: `deleted-${id}@deleted.invalid`,
      fullName: 'Deleted user',
      passwordHash: 'deleted',
      deletedAt: new Date(),
    },
    { where: { id }, transaction },
  );
}

/** @param {{ email: string, passwordHash: string, fullName: string, role?: string }} values */
export function create(values) {
  return User.create(values);
}
