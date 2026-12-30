// Refresh-token sessions (D13): 7-day opaque tokens, rotated on every use; presenting a token
// that was already used or revoked revokes its whole family (spec 12.7.3).
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { sequelize } from '../../config/database.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as audit from '../audit/audit.service.js';
import * as usersService from '../users/users.service.js';
import * as refreshTokensRepository from './refreshTokens.repository.js';
import { RevokedReasons } from './refreshToken.model.js';

/** Only this hash is stored; the raw token exists only in the user's cookie. */
function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function invalidRefreshToken() {
  return new AppError({
    code: ErrorCodes.INVALID_REFRESH_TOKEN,
    status: 401,
    message: 'Session expired. Please log in again.',
  });
}

/**
 * Creates and stores a new refresh token.
 * @param {{ userId: string, familyId?: string }} params Omit familyId to start a new session.
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 * @returns {Promise<{ token: string, expiresAt: Date, record: object }>}
 */
export async function issue({ userId, familyId = randomUUID() }, { transaction } = {}) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);
  const record = await refreshTokensRepository.create(
    { userId, familyId, tokenHash: hashToken(token), expiresAt },
    { transaction },
  );
  return { token, expiresAt, record };
}

/**
 * Exchanges a valid refresh token for a new one in the same family.
 * - Unknown or expired token: 401.
 * - Token already revoked (reuse, which suggests theft): revoke the whole family, then 401.
 * Each new token gets a fresh 7-day expiry (sliding session).
 * @param {string | undefined} token Raw token from the cookie.
 * @param {{ requestId?: string }} [context] For the audit row.
 * @returns {Promise<{ token: string, expiresAt: Date, user: object }>}
 */
export async function rotate(token, { requestId } = {}) {
  if (!token) throw invalidRefreshToken();
  const tokenHash = hashToken(token);

  // Short transaction, no external I/O. The row lock serialises concurrent uses of one token.
  const outcome = await sequelize.transaction(async (transaction) => {
    const current = await refreshTokensRepository.findByHashForUpdate(tokenHash, transaction);
    if (!current) return { status: 'unknown' };

    if (current.revokedAt) {
      const revoked = await refreshTokensRepository.revokeFamily(
        current.familyId,
        RevokedReasons.REUSE_DETECTED,
        transaction,
      );
      // Nothing was still live (e.g. an old cookie sent after logout): no session was at risk,
      // so this is a plain 401, not a security event.
      if (revoked === 0) return { status: 'revoked' };

      await audit.record(
        {
          actor: audit.SYSTEM_ACTOR,
          action: audit.AuditActions.REFRESH_TOKEN_REUSE_DETECTED,
          entity: { type: audit.AuditEntities.USER, id: current.userId },
          after: { familyId: current.familyId, revokedTokens: revoked },
          metadata: { presentedTokenRevokedReason: current.revokedReason },
          requestId,
        },
        { transaction },
      );
      return { status: 'reused', current, revoked };
    }

    if (current.expiresAt <= new Date()) return { status: 'expired' };

    const user = await usersService.findById(current.userId, { transaction });
    if (!user) return { status: 'unknown' };

    const next = await issue({ userId: user.id, familyId: current.familyId }, { transaction });
    await refreshTokensRepository.revoke(
      current.id,
      { reason: RevokedReasons.ROTATED, replacedById: next.record.id },
      transaction,
    );
    return { status: 'rotated', user, next };
  });

  if (outcome.status === 'reused') {
    // Committed above with its audit row, so the family stays revoked even though this
    // request fails. The log line is for alerting; audit_logs is the record.
    logger.warn(
      {
        userId: outcome.current.userId,
        familyId: outcome.current.familyId,
        revokedTokens: outcome.revoked,
      },
      'Refresh token reuse detected; session family revoked',
    );
  }
  if (outcome.status !== 'rotated') throw invalidRefreshToken();

  return { token: outcome.next.token, expiresAt: outcome.next.expiresAt, user: outcome.user };
}

/**
 * Ends every session of an account that is being deleted (S11-07), in that transaction. A refresh
 * running at the same moment may still get a token; it is refused at its next use, because the
 * user is no longer found.
 * @param {string} userId
 * @param {import('sequelize').Transaction} transaction
 */
export async function revokeAllSessions(userId, transaction) {
  await refreshTokensRepository.revokeAllOfUser(
    userId,
    RevokedReasons.ACCOUNT_DELETED,
    transaction,
  );
}

/**
 * Ends the session (family) that a refresh token belongs to. Any token of the family works,
 * including an old rotated or expired one. An unknown or missing token is a no-op, so logout
 * never fails for the client.
 * The row lock makes a concurrent refresh with the same token finish first; otherwise the
 * token it issues would not be visible to this update and would survive the logout.
 * @param {string | undefined} token Raw token from the cookie.
 * @returns {Promise<number>} Number of tokens revoked.
 */
export async function revokeSession(token) {
  if (!token) return 0;
  const tokenHash = hashToken(token);

  return sequelize.transaction(async (transaction) => {
    const current = await refreshTokensRepository.findByHashForUpdate(tokenHash, transaction);
    if (!current) return 0;
    return refreshTokensRepository.revokeFamily(
      current.familyId,
      RevokedReasons.LOGOUT,
      transaction,
    );
  });
}
