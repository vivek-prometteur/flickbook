// Public interface of the audit module (S2-08). Other modules call record() and never touch the
// model or repository.
//
// Rules for callers:
// - Pass the transaction of the change being audited, so the change and its audit row commit
//   or roll back together.
// - No PII in before/after/metadata (emails, names, phone numbers, tokens): ids, roles,
//   statuses and amounts only. Rows are append-only and are not rewritten on anonymization (D14).
import * as auditRepository from './audit.repository.js';

/** Action names: `<area>.<event>`, lowercase (CHECK audit_logs_action_format_chk). */
export const AuditActions = Object.freeze({
  USER_ROLE_CHANGED: 'user.role_changed',
  REFRESH_TOKEN_REUSE_DETECTED: 'auth.refresh_token_reuse_detected',
  MOVIE_ARCHIVED: 'movie.archived',
  MOVIE_UNARCHIVED: 'movie.unarchived',
  CITY_DELETED: 'city.deleted',
  THEATRE_DELETED: 'theatre.deleted',
  SCREEN_DELETED: 'screen.deleted',
  SCREEN_LAYOUT_CHANGED: 'screen.layout_changed',
  SHOW_RESCHEDULED: 'show.rescheduled',
  SHOW_CANCELLED: 'show.cancelled',
});

/** Entity types used in audit rows. */
export const AuditEntities = Object.freeze({
  USER: 'user',
  MOVIE: 'movie',
  CITY: 'city',
  THEATRE: 'theatre',
  SCREEN: 'screen',
  SHOW: 'show',
});

/** Actor for automatic actions (workers, security responses). */
export const SYSTEM_ACTOR = Object.freeze({ type: 'SYSTEM' });

/**
 * @param {string} userId
 * @returns {{ type: 'USER', userId: string }}
 */
export function userActor(userId) {
  return { type: 'USER', userId };
}

/**
 * Writes one audit row.
 * @param {object} entry
 * @param {{ type: 'USER', userId: string } | { type: 'SYSTEM' }} entry.actor
 * @param {string} entry.action One of AuditActions.
 * @param {{ type: string, id?: string }} entry.entity
 * @param {object | null} [entry.before] State before the change (no PII).
 * @param {object | null} [entry.after] State after the change (no PII).
 * @param {string} [entry.reason] Why, as entered by an admin.
 * @param {object} [entry.metadata] Extra context (no PII).
 * @param {string} [entry.requestId] Correlation ID (req.id), links the row to the logs.
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export async function record(
  { actor, action, entity, before = null, after = null, reason, metadata, requestId },
  { transaction } = {},
) {
  await auditRepository.insert(
    {
      actorType: actor.type,
      actorUserId: actor.type === 'USER' ? actor.userId : null,
      action,
      entityType: entity.type,
      entityId: entity.id ?? null,
      before,
      after,
      reason: reason ?? null,
      metadata: metadata ?? null,
      requestId: requestId ?? null,
    },
    { transaction },
  );
}
