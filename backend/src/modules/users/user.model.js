import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Allowed values of users.role (CHECK users_role_chk). */
export const Roles = Object.freeze({
  CUSTOMER: 'CUSTOMER',
  ADMIN: 'ADMIN',
  THEATRE_STAFF: 'THEATRE_STAFF',
});

/**
 * Schema mapping for the users table (migration 20261214100000). Constraints live in the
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
  },
  { sequelize, tableName: 'users', modelName: 'User' },
);
