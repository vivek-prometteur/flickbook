// Public interface of the users module. Other modules (auth, bookings, admin) call these
// functions and never import the users repository or model directly (CLAUDE.md §3).
import { ForeignKeyConstraintError, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as audit from '../audit/audit.service.js';
import { Roles } from './user.model.js';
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
    theatreId: user.theatreId ?? null,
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
 * - Setting the role (and theatre) a user already has changes nothing and writes no audit row.
 * - THEATRE_STAFF belong to one theatre and scan only its tickets (D12); an unknown one → 404
 *   THEATRE_NOT_FOUND. Any other role has none.
 * - Existing sessions are not revoked: the new role reaches access tokens at the next refresh
 *   (within 15 minutes, D13) and /auth/me shows it at once.
 * @param {object} params
 * @param {string} params.actorUserId Admin making the change.
 * @param {string} params.userId User being changed.
 * @param {string} params.role New role (validated against Roles).
 * @param {string} [params.theatreId] With THEATRE_STAFF only (validated).
 * @param {string} params.reason Why, as entered by the admin.
 * @param {string} [params.requestId]
 * @returns {Promise<{ user: object, changed: boolean }>}
 */
export async function changeRole({
  actorUserId,
  userId,
  role,
  theatreId = null,
  reason,
  requestId,
}) {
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

    const before = { role: user.role, theatreId: user.theatreId };
    if (before.role === role && before.theatreId === theatreId) {
      return { user: toPublicUser(user), changed: false };
    }

    await updateRole(userId, { role, theatreId }, transaction);
    await audit.record(
      {
        actor: audit.userActor(actorUserId),
        action: audit.AuditActions.USER_ROLE_CHANGED,
        entity: { type: audit.AuditEntities.USER, id: userId },
        before,
        after: { role, theatreId },
        reason,
        requestId,
      },
      { transaction },
    );

    user.role = role;
    user.theatreId = theatreId;
    return { user: toPublicUser(user), changed: true };
  });
}

async function updateRole(userId, values, transaction) {
  try {
    await usersRepository.updateRole(userId, values, transaction);
  } catch (error) {
    if (!(error instanceof ForeignKeyConstraintError)) throw error;
    throw new AppError({
      code: ErrorCodes.THEATRE_NOT_FOUND,
      status: 404,
      message: 'Theatre not found',
      cause: error,
    });
  }
}

/**
 * The theatre whose tickets a user may scan (D12), as stored now.
 * @param {string} userId
 * @returns {Promise<string | null>} null: not theatre staff, or no theatre assigned yet
 */
export async function getStaffTheatre(userId) {
  const user = await usersRepository.findById(userId);
  return user?.role === Roles.THEATRE_STAFF ? user.theatreId : null;
}

/**
 * Deletes an account the only way we do (S11-07; D14, spec 12.7.16): its personal data is
 * replaced, the row stays for the bookings and payments that refer to it. Audited, without the old
 * values. The caller has checked the password and ends the sessions in the same transaction.
 * @param {{ userId: string, passwordHash: string, requestId?: string }} params passwordHash: the
 *   one the password was checked against
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<boolean>} false: deleted or changed meanwhile; nothing was written
 */
export async function anonymizeUser({ userId, passwordHash, requestId }, transaction) {
  const user = await usersRepository.findByIdForUpdate(userId, transaction);
  if (user?.passwordHash !== passwordHash) return false;
  await usersRepository.anonymize(userId, transaction);
  await audit.record(
    {
      actor: audit.userActor(userId),
      action: audit.AuditActions.USER_DELETED,
      entity: { type: audit.AuditEntities.USER, id: userId },
      requestId,
    },
    { transaction },
  );
  return true;
}
