import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { purgeInBatches } from '../../shared/utils/purgeInBatches.js';
import * as idempotencyRepository from './idempotency.repository.js';

// Idempotency (S5-05, R3; spec §9.4). Rules:
// - Scope: one operation (e.g. 'reservations:create') per user; keys never cross users.
// - Fingerprint: SHA-256 of the scope and the canonical validated body, with the path parameters if the
//   route has any (object keys sorted, array order kept), so whitespace or key order in the JSON does not matter.
// - Retention: IDEMPOTENCY_KEY_TTL_HOURS (default 24); after that the key is free again.
// - Same key + same fingerprint: the stored response is replayed; while the first request is
//   still running → 409 IDEMPOTENCY_REQUEST_IN_PROGRESS. Different fingerprint → 422
//   IDEMPOTENCY_KEY_REUSED. A 5xx outcome releases the key so the request can be retried.

/** JSON with object keys sorted at every level; arrays keep their order. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** @param {string} scope @param {unknown} body */
export function requestHash(scope, body) {
  return createHash('sha256')
    .update(`${scope}\n${canonicalJson(body ?? {})}`)
    .digest('hex');
}

/**
 * Starts an idempotent request. Returns `{ id }` when this request owns the key and must run,
 * or `{ replay: { status, body } }` when an earlier identical request already finished.
 * @param {{ scope: string, userId: string, key: string, body: unknown }} params
 * @returns {Promise<{ id: string } | { replay: { status: number, body: unknown } }>}
 */
export async function begin({ scope, userId, key, body }) {
  const hash = requestHash(scope, body);
  const ttlHours = env.IDEMPOTENCY_KEY_TTL_HOURS;
  // Two passes: the existing row can expire and be purged between our insert and our read.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const id = await idempotencyRepository.claim({
      scope,
      userId,
      key,
      requestHash: hash,
      ttlHours,
    });
    if (id) return { id };

    const row = await idempotencyRepository.find({ scope, userId, key });
    if (!row) continue;
    if (row.expired) {
      if (await idempotencyRepository.reclaimExpired({ id: row.id, requestHash: hash, ttlHours })) {
        return { id: row.id };
      }
      continue;
    }
    if (row.requestHash !== hash) {
      throw new AppError({
        code: ErrorCodes.IDEMPOTENCY_KEY_REUSED,
        status: 422,
        message: 'This Idempotency-Key was already used for a different request',
      });
    }
    if (row.status === 'COMPLETED') {
      return { replay: { status: row.responseStatus, body: row.responseBody } };
    }
    throw new AppError({
      code: ErrorCodes.IDEMPOTENCY_REQUEST_IN_PROGRESS,
      status: 409,
      message: 'A request with this Idempotency-Key is still being processed; retry shortly',
      retryAfterSeconds: 1,
    });
  }
  throw new Error('Idempotency key could not be claimed');
}

/** Stores the outcome of an owned key. @param {string} id @param {number} status @param {unknown} body */
export function complete(id, status, body) {
  return idempotencyRepository.complete({ id, responseStatus: status, responseBody: body });
}

/** Frees an owned key after a failure that should not be replayed. @param {string} id */
export function release(id) {
  return idempotencyRepository.release(id);
}

/**
 * Cleanup job (S12-08): deletes keys past their retention. They already count as free, so no
 * request can tell the difference.
 * @returns {Promise<{ deleted: number, batches: number }>}
 */
export function purgeExpiredKeys() {
  return purgeInBatches(idempotencyRepository.deleteExpired);
}
