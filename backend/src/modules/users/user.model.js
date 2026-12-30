import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Allowed values of users.role (CHECK users_role_chk). */
export const Roles = Object.freeze({
  CUSTOMER: 'CUSTOMER',
  ADMIN: 'ADMIN',
  THEATRE_STAFF: 'THEATRE_STAFF',
});

/**
 * Schema mapping for the users table (migrations 20261214100000, 20261230100000,
 * 20261230300000). Constraints live in the
 * database; this model only maps columns.
 */
export class User extends Model {}

User.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    email: { type: DataTypes.STRING(254), allowNull: false },
    passwordHash: { type: DataTypes.TEXT, allowNull: false },
    fullName: { type: DataTypes.STRING(100), allowNull: false },
    role: { type: DataTypes.STRING(20), allowNull: false, defaultValue: Roles.CUSTOMER },
    theatreId: { type: DataTypes.UUID, allowNull: true }, // THEATRE_STAFF only (D12)
    deletedAt: { type: DataTypes.DATE, allowNull: true }, // personal data removed (D14)
  },
  { sequelize, tableName: 'users', modelName: 'User' },
);
