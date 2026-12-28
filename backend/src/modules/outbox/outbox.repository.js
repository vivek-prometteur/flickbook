import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

/**
 * Inserts one PENDING event, due at once.
 * @param {{ aggregateType: string, aggregateId: string, eventType: string, payload: object }} event
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertEvent({ aggregateType, aggregateId, eventType, payload }, transaction) {
  await sequelize.query(
    `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload)
     VALUES (:aggregateType, :aggregateId, :eventType, CAST(:payload AS jsonb))`,
    {
      replacements: { aggregateType, aggregateId, eventType, payload: JSON.stringify(payload) },
      type: QueryTypes.INSERT,
      transaction,
    },
  );
}

/**
 * Claims the oldest due PENDING event for `leaseMs`: counts the attempt and moves
 * next_attempt_at ahead, in one statement. An event another worker is claiming is skipped, not
 * waited for. Uses outbox_events_pending_idx.
 * @param {{ leaseMs: number }} params
 * @returns {Promise<{ id: string, aggregateType: string, aggregateId: string, eventType: string,
 *   payload: object, attempts: number, createdAt: Date } | undefined>} attempts includes this one
 */
export async function claimNextEvent({ leaseMs }) {
  const [row] = await sequelize.query(
    `UPDATE outbox_events
     SET attempts = attempts + 1, updated_at = now(),
         next_attempt_at = now() + make_interval(secs => :leaseSeconds)
     WHERE id = (
       SELECT id FROM outbox_events
       WHERE status = 'PENDING' AND next_attempt_at <= now()
       ORDER BY next_attempt_at, id
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id, aggregate_type AS "aggregateType", aggregate_id AS "aggregateId",
               event_type AS "eventType", payload, attempts, created_at AS "createdAt"`,
    { replacements: { leaseSeconds: leaseMs / 1000 }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * Updates a claimed event, only while this claim is still the latest one: if the lease ran out
 * and another worker claimed it again (attempts moved on), nothing changes.
 * @returns {Promise<boolean>} whether the row was updated
 */
async function updateClaimed({ id, attempts }, assignments, replacements = {}) {
  const rows = await sequelize.query(
    `UPDATE outbox_events SET ${assignments}, updated_at = now()
     WHERE id = :id AND status = 'PENDING' AND attempts = :attempts
     RETURNING id`,
    { replacements: { id, attempts, ...replacements }, type: QueryTypes.SELECT },
  );
  return rows.length > 0;
}

/** @param {{ id: string, attempts: number }} event as claimed */
export function markPublished(event) {
  return updateClaimed(event, `status = 'PUBLISHED', published_at = now()`);
}

/**
 * Failed attempt: stays PENDING, due again after delayMs.
 * @param {{ id: string, attempts: number }} event as claimed
 * @param {{ error: string, delayMs: number }} params error: short message, no PII
 */
export function scheduleRetry(event, { error, delayMs }) {
  return updateClaimed(
    event,
    'last_error = :error, next_attempt_at = now() + make_interval(secs => :delaySeconds)',
    { error: error.slice(0, 500), delaySeconds: delayMs / 1000 },
  );
}

/** Last attempt failed. @param {{ id: string, attempts: number }} event @param {string} error */
export function markFailed(event, error) {
  return updateClaimed(event, `status = 'FAILED', last_error = :error`, {
    error: error.slice(0, 500),
  });
}
