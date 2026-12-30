import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

// idempotency_keys persistence (S5-05, migration 20261222200000). Each call is its own short
// autocommit statement: the key is claimed before the business transaction starts and its
// outcome stored after that transaction has ended.

/**
 * Claims a key: inserts an IN_PROGRESS row unless (scope, user, key) already exists.
 * @param {{ scope: string, userId: string, key: string, requestHash: string,
 *   ttlHours: number }} values
 * @returns {Promise<string | undefined>} The new row id, or undefined if the key exists.
 */
export async function claim({ scope, userId, key, requestHash, ttlHours }) {
  const [row] = await sequelize.query(
    `
    INSERT INTO idempotency_keys (scope, user_id, key, request_hash, expires_at)
    VALUES (:scope, :userId, :key, :requestHash, now() + make_interval(hours => :ttlHours))
    ON CONFLICT (scope, user_id, key) DO NOTHING
    RETURNING id
    `,
    { replacements: { scope, userId, key, requestHash, ttlHours }, type: QueryTypes.SELECT },
  );
  return row?.id;
}

/**
 * @param {{ scope: string, userId: string, key: string }} where
 * @returns {Promise<{ id: string, requestHash: string, status: string,
 *   responseStatus: number | null, responseBody: unknown, expired: boolean } | undefined>}
 */
export async function find({ scope, userId, key }) {
  const [row] = await sequelize.query(
    `
    SELECT id, request_hash AS "requestHash", status, response_status AS "responseStatus",
           response_body AS "responseBody", (expires_at <= now()) AS expired
    FROM idempotency_keys
    WHERE scope = :scope AND user_id = :userId AND key = :key
    `,
    { replacements: { scope, userId, key }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * Re-claims an expired row for a new request. The expires_at condition makes this safe when two
 * requests race for the same expired key: only one gets the row back.
 * @param {{ id: string, requestHash: string, ttlHours: number }} values
 * @returns {Promise<boolean>} true if this caller now owns the row.
 */
export async function reclaimExpired({ id, requestHash, ttlHours }) {
  const rows = await sequelize.query(
    `
    UPDATE idempotency_keys
    SET request_hash = :requestHash, status = 'IN_PROGRESS', response_status = NULL,
        response_body = NULL, created_at = now(), updated_at = now(),
        expires_at = now() + make_interval(hours => :ttlHours)
    WHERE id = :id AND expires_at <= now()
    RETURNING id
    `,
    { replacements: { id, requestHash, ttlHours }, type: QueryTypes.SELECT },
  );
  return rows.length === 1;
}

/**
 * Stores the response of the request that owns the row.
 * @param {{ id: string, responseStatus: number, responseBody: unknown }} values
 */
export async function complete({ id, responseStatus, responseBody }) {
  await sequelize.query(
    `
    UPDATE idempotency_keys
    SET status = 'COMPLETED', response_status = :responseStatus,
        response_body = CAST(:responseBody AS jsonb), updated_at = now()
    WHERE id = :id AND status = 'IN_PROGRESS'
    `,
    { replacements: { id, responseStatus, responseBody: JSON.stringify(responseBody) } },
  );
}

/**
 * Deletes an IN_PROGRESS row so the key can be used again (the request failed with a 5xx).
 * @param {string} id
 */
export async function release(id) {
  await sequelize.query(`DELETE FROM idempotency_keys WHERE id = :id AND status = 'IN_PROGRESS'`, {
    replacements: { id },
  });
}

/**
 * Deletes up to `limit` expired keys, oldest first (S12-08). A row being re-claimed right now is
 * skipped. Uses idempotency_keys_expires_idx.
 * @param {number} limit
 * @returns {Promise<number>} rows deleted
 */
export async function deleteExpired(limit) {
  const [row] = await sequelize.query(
    `
    WITH expired AS MATERIALIZED (
      SELECT id FROM idempotency_keys
      WHERE expires_at <= now()
      ORDER BY expires_at
      LIMIT :limit
      FOR UPDATE SKIP LOCKED
    ), deleted AS (
      DELETE FROM idempotency_keys USING expired
      WHERE idempotency_keys.id = expired.id
      RETURNING 1
    )
    SELECT count(*)::int AS count FROM deleted
    `,
    { replacements: { limit }, type: QueryTypes.SELECT },
  );
  return row.count;
}
