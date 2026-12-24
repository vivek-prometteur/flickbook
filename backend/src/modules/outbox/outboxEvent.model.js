import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Dispatch state of an outbox event (CHECK outbox_events_status_chk). */
export const OutboxEventStatus = Object.freeze({
  PENDING: 'PENDING', // waiting for the publisher (first try or a retry at nextAttemptAt)
  PUBLISHED: 'PUBLISHED',
  FAILED: 'FAILED', // retries used up; needs attention
});

/**
 * Schema mapping for outbox_events (migration 20261224100000, R5): an event stored in the same
 * transaction as the change it describes and dispatched after commit. No PII in payload.
 * id is a bigint: pg returns it as a string.
 */
export class OutboxEvent extends Model {}

OutboxEvent.init(
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    aggregateType: { type: DataTypes.STRING(40), allowNull: false },
    aggregateId: { type: DataTypes.UUID, allowNull: false },
    eventType: { type: DataTypes.STRING(64), allowNull: false },
    payload: { type: DataTypes.JSONB, allowNull: false },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: OutboxEventStatus.PENDING,
    },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    lastError: { type: DataTypes.STRING(500), allowNull: true },
    publishedAt: { type: DataTypes.DATE, allowNull: true },
  },
  { sequelize, tableName: 'outbox_events', modelName: 'OutboxEvent' },
);
