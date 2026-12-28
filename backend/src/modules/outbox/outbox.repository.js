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
