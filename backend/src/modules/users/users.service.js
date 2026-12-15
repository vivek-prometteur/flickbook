// Public interface of the users module. Other modules (auth, bookings, admin) call these
// functions and never import the users repository or model directly (CLAUDE.md §3).
import { UniqueConstraintError } from 'sequelize';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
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
