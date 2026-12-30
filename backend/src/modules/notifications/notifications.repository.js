import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { Notification } from './notification.model.js';

/**
 * Inserts PENDING notifications, due at once. One whose dedupe key exists already is ignored.
 * @param {Array<{ userId: string, type: string, dedupeKey: string, data: object }>} rows
 */
export async function insertNotifications(rows) {
  if (rows.length === 0) return;
  await Notification.bulkCreate(rows, { ignoreDuplicates: true, returning: false });
}

/**
 * Claims the most overdue PENDING notification for `leaseMs`, as the outbox does with its events:
 * counts the attempt and moves next_attempt_at ahead, in one statement; one that another worker is
 * claiming is skipped. Uses notifications_pending_idx.
 * @param {{ leaseMs: number }} params
 * @returns {Promise<{ id: string, userId: string, type: string, data: object,
 *   attempts: number } | undefined>} attempts includes this one
 */
export async function claimNext({ leaseMs }) {
  const [row] = await sequelize.query(
    `UPDATE notifications
     SET attempts = attempts + 1, updated_at = now(),
         next_attempt_at = now() + make_interval(secs => :leaseSeconds)
     WHERE id = (
       SELECT id FROM notifications
       WHERE status = 'PENDING' AND next_attempt_at <= now()
       ORDER BY next_attempt_at, id
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id, user_id AS "userId", type, data, attempts`,
    { replacements: { leaseSeconds: leaseMs / 1000 }, type: QueryTypes.SELECT },
  );
  return row;
}

/** Updates a claimed notification, only while this claim is still the latest one. */
async function updateClaimed({ id, attempts }, assignments, replacements = {}) {
  const rows = await sequelize.query(
    `UPDATE notifications SET ${assignments}, updated_at = now()
     WHERE id = :id AND status = 'PENDING' AND attempts = :attempts
     RETURNING id`,
    { replacements: { id, attempts, ...replacements }, type: QueryTypes.SELECT },
  );
  return rows.length > 0;
}

/** @param {{ id: string, attempts: number }} claimed */
export function markSent(claimed) {
  return updateClaimed(claimed, `status = 'SENT', sent_at = now(), last_error = NULL`);
}

/** @param {{ id: string, attempts: number }} claimed @param {string} reason */
export function markSkipped(claimed, reason) {
  return updateClaimed(claimed, `status = 'SKIPPED', last_error = :reason`, { reason });
}

/** @param {{ id: string, attempts: number }} claimed @param {string} error no PII */
export function markFailed(claimed, error) {
  return updateClaimed(claimed, `status = 'FAILED', last_error = :error`, {
    error: error.slice(0, 200),
  });
}

/**
 * Failed attempt: stays PENDING, due again after delayMs.
 * @param {{ id: string, attempts: number }} claimed
 * @param {{ error: string, delayMs: number }} params error: no PII
 */
export function scheduleRetry(claimed, { error, delayMs }) {
  return updateClaimed(
    claimed,
    'last_error = :error, next_attempt_at = now() + make_interval(secs => :delaySeconds)',
    { error: error.slice(0, 200), delaySeconds: delayMs / 1000 },
  );
}

/**
 * Deletes up to `limit` notifications finished more than `retentionDays` ago, oldest first
 * (S12-08). Never a PENDING one, however old. Uses notifications_finished_idx.
 * @param {{ limit: number, retentionDays: number }} params
 * @returns {Promise<number>} rows deleted
 */
export async function deleteFinished({ limit, retentionDays }) {
  const [row] = await sequelize.query(
    `WITH finished AS MATERIALIZED (
       SELECT id FROM notifications
       WHERE status <> 'PENDING' AND updated_at <= now() - make_interval(days => :retentionDays)
       ORDER BY updated_at
       LIMIT :limit
       FOR UPDATE SKIP LOCKED
     ), deleted AS (
       DELETE FROM notifications USING finished
       WHERE notifications.id = finished.id
       RETURNING 1
     )
     SELECT count(*)::int AS count FROM deleted`,
    { replacements: { limit, retentionDays }, type: QueryTypes.SELECT },
  );
  return row.count;
}
