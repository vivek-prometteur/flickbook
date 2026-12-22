// Lock handling for short row-locking transactions (S5-06; CLAUDE.md §4.2, R2).
//
// - setLockTimeout: first statement of the transaction; a lock wait longer than this fails with
//   SQLSTATE 55P03 instead of hanging, and the transaction rolls back.
// - withLockRetry: runs the WHOLE transaction again on 40P01 (deadlock) or 55P03 (lock
//   timeout) only, at most `retries` times, after a random wait ("full jitter": 0..base*2^n ms)
//   so competing requests do not retry in step. Every other error is thrown at once. When the
//   retries run out → 503 RESOURCE_BUSY (a 5xx, so an idempotency key is released for a retry).
import { setTimeout as sleep } from 'node:timers/promises';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { AppError, ErrorCodes } from '../errors/AppError.js';

const RETRYABLE_SQLSTATES = new Set(['40P01', '55P03']);

/** SQLSTATE of a pg error, plain or wrapped by Sequelize. @param {any} error */
export function sqlState(error) {
  return error?.original?.code ?? error?.parent?.code ?? error?.code;
}

/** True for deadlock (40P01) and lock timeout (55P03), the only errors worth retrying. */
export function isLockConflict(error) {
  return RETRYABLE_SQLSTATES.has(sqlState(error));
}

/**
 * Sets lock_timeout for the rest of this transaction only (SET LOCAL).
 * @param {import('sequelize').Transaction} transaction
 * @param {number} ms Whole milliseconds > 0.
 */
export async function setLockTimeout(transaction, ms) {
  if (!Number.isInteger(ms) || ms <= 0) throw new Error(`Invalid lock timeout ${ms}`);
  // SET does not take bind parameters; ms is a validated integer.
  await sequelize.query(`SET LOCAL lock_timeout = '${ms}ms'`, { transaction });
}

/**
 * Runs `attempt` (one whole transaction) and retries it on lock conflicts.
 * @template T
 * @param {(attemptNumber: number) => Promise<T>} attempt Called with 1, 2, …
 * @param {object} options
 * @param {string} options.label Names the operation in logs.
 * @param {number} options.retries Retries after the first try (0–3).
 * @param {number} options.baseDelayMs Jitter cap for the first retry; doubles each time.
 * @param {() => number} [options.random] Injected for checks; defaults to Math.random.
 * @returns {Promise<T>}
 */
export async function withLockRetry(
  attempt,
  { label, retries, baseDelayMs, random = Math.random },
) {
  for (let number = 1; ; number += 1) {
    try {
      return await attempt(number);
    } catch (error) {
      if (!isLockConflict(error)) throw error;
      if (number > retries) {
        logger.warn(
          { label, attempts: number, sqlState: sqlState(error) },
          'Lock retries exhausted',
        );
        throw new AppError({
          code: ErrorCodes.RESOURCE_BUSY,
          status: 503,
          message: 'The system is busy with these seats; please try again in a moment',
          cause: error,
          retryAfterSeconds: 1,
        });
      }
      const delayMs = Math.floor(random() * baseDelayMs * 2 ** (number - 1));
      logger.info(
        { label, attempt: number, sqlState: sqlState(error), delayMs },
        'Lock conflict, retrying',
      );
      await sleep(delayMs);
    }
  }
}
