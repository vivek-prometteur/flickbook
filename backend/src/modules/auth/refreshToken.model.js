import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Allowed values of refresh_tokens.revoked_reason (CHECK refresh_tokens_revoked_reason_chk). */
export const RevokedReasons = Object.freeze({
  ROTATED: 'ROTATED',
  LOGOUT: 'LOGOUT',
  REUSE_DETECTED: 'REUSE_DETECTED',
  ADMIN: 'ADMIN',
  ACCOUNT_DELETED: 'ACCOUNT_DELETED',
});

/** Schema mapping for refresh_tokens (migration 20261214100000). */
export class RefreshToken extends Model {}

RefreshToken.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    userId: { type: DataTypes.UUID, allowNull: false },
    familyId: { type: DataTypes.UUID, allowNull: false },
    tokenHash: { type: DataTypes.CHAR(64), allowNull: false },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    revokedAt: { type: DataTypes.DATE },
    revokedReason: { type: DataTypes.STRING(20) },
    replacedById: { type: DataTypes.UUID },
  },
  {
    sequelize,
    tableName: 'refresh_tokens',
    modelName: 'RefreshToken',
    updatedAt: false,
  },
);
