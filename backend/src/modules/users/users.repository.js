import { User } from './user.model.js';

/** @param {string} email Already normalized (trimmed, lowercase). */
export function findByEmail(email) {
  return User.findOne({ where: { email } });
}

/** @param {{ email: string, passwordHash: string, fullName: string, role?: string }} values */
export function create(values) {
  return User.create(values);
}
