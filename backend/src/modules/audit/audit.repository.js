import { AuditLog } from './auditLog.model.js';

/**
 * @param {object} values Column values (camelCase).
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function insert(values, { transaction } = {}) {
  return AuditLog.create(values, { transaction });
}
