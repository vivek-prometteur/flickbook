import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Schema mapping for audit_logs (migration 20261215100000). Append-only: insert, never update. */
export class AuditLog extends Model {}

AuditLog.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    actorType: { type: DataTypes.STRING(10), allowNull: false },
    actorUserId: { type: DataTypes.UUID },
    action: { type: DataTypes.STRING(64), allowNull: false },
    entityType: { type: DataTypes.STRING(40), allowNull: false },
    entityId: { type: DataTypes.STRING(64) },
    before: { type: DataTypes.JSONB },
    after: { type: DataTypes.JSONB },
    reason: { type: DataTypes.STRING(500) },
    metadata: { type: DataTypes.JSONB },
    requestId: { type: DataTypes.STRING(128) },
  },
  {
    sequelize,
    tableName: 'audit_logs',
    modelName: 'AuditLog',
    updatedAt: false,
  },
);
