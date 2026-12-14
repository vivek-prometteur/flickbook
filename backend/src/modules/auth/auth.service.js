import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as usersService from '../users/users.service.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.js';
import { signAccessToken } from './accessToken.js';

/**
 * Creates a CUSTOMER account. Does not log the user in; the client calls login next.
 * @param {{ email: string, password: string, fullName: string }} input Validated body.
 */
export async function register({ email, password, fullName }) {
  const passwordHash = await hashPassword(password);
  const user = await usersService.createCustomer({ email, passwordHash, fullName });
  return { user: usersService.toPublicUser(user) };
}

/**
 * Checks credentials and issues an access token. A missing account and a wrong password give
 * the same error, status and timing, so login cannot be used to discover registered emails.
 * The refresh token and its cookie are added in S2-03 / S2-05.
 * @param {{ email: string, password: string }} input Validated body.
 */
export async function login({ email, password }) {
  const user = await usersService.findByEmailForLogin(email);
  const ok = user
    ? await verifyPassword(user.passwordHash, password)
    : await verifyAgainstDummy(password);

  if (!ok) {
    throw new AppError({
      code: ErrorCodes.INVALID_CREDENTIALS,
      status: 401,
      message: 'Invalid email or password',
    });
  }

  return {
    ...signAccessToken(user),
    tokenType: 'Bearer',
    user: usersService.toPublicUser(user),
  };
}
