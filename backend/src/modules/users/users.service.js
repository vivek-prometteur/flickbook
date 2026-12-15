// Public interface of the users module. Other modules (auth, bookings, admin) call these
// functions and never import the users repository or model directly (CLAUDE.md §3).
import { UniqueConstraintError } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as audit from '../audit/audit.service.js';
import * as usersRepository from './users.repository.js';

/** Role names, re-exported so other modules (and authorize()) never import the model. */
export { Roles } from './user.model.js';

/** Fields that are safe to send to clients. Never includes password_hash. */
export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

/**
 * Creates a CUSTOMER account. The caller hashes the password first.
 * @param {{ email: string, passwordHash: string, fullName: string }} values
 */
export async function createCustomer({ email, passwordHash, fullName }) {
  try {
    return await usersRepository.create({ email, passwordHash, fullName });
  } catch (error) {
    // The UNIQUE constraint is the real guard; it also covers two signups racing.
    if (error instanceof UniqueConstraintError) {
      throw new AppError({
        code: ErrorCodes.EMAIL_ALREADY_REGISTERED,
        status: 409,
        message: 'An account with this email already exists',
        cause: error,
      });
    }
    throw error;
  }
}

/**
 * @param {string} id
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function findById(id, options) {
  return usersRepository.findById(id, options);
}

/** Returns the user including passwordHash, for credential checks only. */
export function findByEmailForLogin(email) {
  return usersRepository.findByEmail(email);
}

/**
 * Admin changes a user's role; the change and its audit row commit together (spec 12.9.7).
 * - An admin cannot change their own role, so the last admin cannot lock everyone out by
 *   mistake.
 * - Setting the role a user already has changes nothing and writes no audit row.
 * - Existing sessions are not revoked: the new role reaches access tokens at the next refresh
 *   (within 15 minutes, D13) and /auth/me shows it at once.
 * @param {object} params
 * @param {string} params.actorUserId Admin making the change.
 * @param {string} params.userId User being changed.
 * @param {string} params.role New role (validated against Roles).
 * @param {string} params.reason Why, as entered by the admin.
 * @param {string} [params.requestId]
 * @returns {Promise<{ user: object, changed: boolean }>}
 */
export async function changeRole({ actorUserId, userId, role, reason, requestId }) {
  if (actorUserId === userId) {
    throw new AppError({
      code: ErrorCodes.CANNOT_CHANGE_OWN_ROLE,
      status: 409,
      message: 'You cannot change your own role',
    });
  }

  return sequelize.transaction(async (transaction) => {
    const user = await usersRepository.findByIdForUpdate(userId, transaction);
    if (!user) throw AppError.notFound('User not found');

    const previousRole = user.role;
    if (previousRole === role) return { user: toPublicUser(user), changed: false };

    await usersRepository.updateRole(userId, role, transaction);
    await audit.record(
      {
        actor: audit.userActor(actorUserId),
        action: audit.AuditActions.USER_ROLE_CHANGED,
        entity: { type: audit.AuditEntities.USER, id: userId },
        before: { role: previousRole },
        after: { role },
        reason,
        requestId,
      },
      { transaction },
    );

    user.role = role;
    return { user: toPublicUser(user), changed: true };
  });
}
