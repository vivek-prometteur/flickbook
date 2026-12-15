import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as usersService from '../users/users.service.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.js';
import { signAccessToken } from './accessToken.js';
import * as refreshTokensService from './refreshTokens.service.js';

/** Response body shared by login and refresh. The refresh token is never in the body. */
function sessionBody(user) {
  return {
    ...signAccessToken(user),
    tokenType: 'Bearer',
    user: usersService.toPublicUser(user),
  };
}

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
 * Checks credentials, starts a new refresh-token family and issues an access token.
 * A missing account and a wrong password give the same error, status and timing, so login
 * cannot be used to discover registered emails.
 * @param {{ email: string, password: string }} input Validated body.
 * @returns {Promise<{ body: object, refresh: { token: string, expiresAt: Date } }>}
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

  const { token, expiresAt } = await refreshTokensService.issue({ userId: user.id });
  return { body: sessionBody(user), refresh: { token, expiresAt } };
}

/**
 * Rotates the refresh token and issues a new access token with the user's current role.
 * @param {string | undefined} refreshToken Raw token from the cookie.
 * @returns {Promise<{ body: object, refresh: { token: string, expiresAt: Date } }>}
 */
export async function refresh(refreshToken) {
  const { token, expiresAt, user } = await refreshTokensService.rotate(refreshToken);
  return { body: sessionBody(user), refresh: { token, expiresAt } };
}
