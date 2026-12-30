import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AuditLog } from './auditLog.model.js';

/**
 * @param {object} values Column values (camelCase).
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function insert(values, { transaction } = {}) {
  return AuditLog.create(values, { transaction });
}

const FILTERS = Object.freeze({
  action: 'a.action = :action',
  entityType: 'a.entity_type = :entityType',
  entityId: 'a.entity_id = :entityId',
  actorUserId: 'a.actor_user_id = :actorUserId',
});

/**
 * One page of the audit log, newest first, and how many rows match (S11-05). The actor's email is
 * read from users, never stored here, so a deleted account shows its placeholder (D14).
 * @param {{ action?: string, entityType?: string, entityId?: string,
 *   actorUserId?: string }} filters
 * @param {{ limit: number, offset: number }} page
 * @returns {Promise<{ rows: object[], count: number }>}
 */
export async function findPage(filters, { limit, offset }) {
  const conditions = Object.keys(FILTERS)
    .filter((name) => filters[name] !== undefined)
    .map((name) => FILTERS[name]);
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const query = (text) =>
    sequelize.query(text, {
      replacements: { ...filters, limit, offset },
      type: QueryTypes.SELECT,
    });
  const [rows, [{ count }]] = await Promise.all([
    query(
      `SELECT a.id, a.actor_type AS "actorType", a.actor_user_id AS "actorUserId",
              u.email AS "actorEmail", a.action, a.entity_type AS "entityType",
              a.entity_id AS "entityId", a.before, a.after, a.reason, a.metadata,
              a.request_id AS "requestId", a.created_at AS "createdAt"
       FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
       ${where}
       ORDER BY a.created_at DESC, a.id
       LIMIT :limit OFFSET :offset`,
    ),
    query(`SELECT count(*)::int AS count FROM audit_logs a ${where}`),
  ]);
  return { rows, count };
}
