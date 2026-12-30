import { Op } from 'sequelize';
import { RefreshToken } from './refreshToken.model.js';

/**
 * @param {{ userId: string, familyId: string, tokenHash: string, expiresAt: Date }} values
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function create(values, { transaction } = {}) {
  return RefreshToken.create(values, { transaction });
}

/**
 * Finds a token by hash and locks its row (SELECT ... FOR UPDATE) until the transaction ends,
 * so two requests presenting the same token are handled one after the other.
 * @param {string} tokenHash
 * @param {import('sequelize').Transaction} transaction
 */
export function findByHashForUpdate(tokenHash, transaction) {
  return RefreshToken.findOne({
    where: { tokenHash },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
}

/**
 * @param {string} id
 * @param {{ reason: string, replacedById?: string }} change
 * @param {import('sequelize').Transaction} transaction
 */
export function revoke(id, { reason, replacedById = null }, transaction) {
  return RefreshToken.update(
    { revokedAt: new Date(), revokedReason: reason, replacedById },
    { where: { id, revokedAt: null }, transaction },
  );
}

/**
 * Revokes every still-active token of a user, in all sessions.
 * @param {string} userId
 * @param {string} reason
 * @param {import('sequelize').Transaction} transaction
 */
export async function revokeAllOfUser(userId, reason, transaction) {
  await RefreshToken.update(
    { revokedAt: new Date(), revokedReason: reason },
    { where: { userId, revokedAt: { [Op.is]: null } }, transaction },
  );
}

/**
 * Revokes every still-active token in a family. Returns the number of rows revoked.
 * @param {string} familyId
 * @param {string} reason
 * @param {import('sequelize').Transaction} transaction
 */
export async function revokeFamily(familyId, reason, transaction) {
  const [count] = await RefreshToken.update(
    { revokedAt: new Date(), revokedReason: reason },
    { where: { familyId, revokedAt: { [Op.is]: null } }, transaction },
  );
  return count;
}
