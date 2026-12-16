import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Allowed values of seats.category (CHECK seats_category_chk); the S4 pricing keys (R10). */
export const SeatCategories = Object.freeze(['STANDARD', 'PREMIUM', 'RECLINER']);

/**
 * Schema mapping for the screens table (migration 20261216300000). Constraints live in the
 * database; these models only map columns.
 */
export class Screen extends Model {}

Screen.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    theatreId: { type: DataTypes.UUID, allowNull: false },
    name: { type: DataTypes.STRING(100), allowNull: false },
    layoutVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  },
  { sequelize, tableName: 'screens', modelName: 'Screen' },
);

/** One physical seat of one layout version. Rows are never updated, so no updated_at. */
export class Seat extends Model {}

Seat.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    screenId: { type: DataTypes.UUID, allowNull: false },
    layoutVersion: { type: DataTypes.INTEGER, allowNull: false },
    rowLabel: { type: DataTypes.STRING(2), allowNull: false },
    seatNumber: { type: DataTypes.SMALLINT, allowNull: false },
    gridRow: { type: DataTypes.SMALLINT, allowNull: false },
    gridCol: { type: DataTypes.SMALLINT, allowNull: false },
    category: { type: DataTypes.STRING(20), allowNull: false },
    isDisabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  },
  { sequelize, tableName: 'seats', modelName: 'Seat', updatedAt: false },
);
