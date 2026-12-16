import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/**
 * Schema mapping for the theatres table (migration 20261216200000). Constraints live in the
 * database; this model only maps columns.
 */
export class Theatre extends Model {}

Theatre.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    cityId: { type: DataTypes.UUID, allowNull: false },
    name: { type: DataTypes.STRING(150), allowNull: false },
    address: { type: DataTypes.STRING(500), allowNull: false },
    // IANA zone, e.g. Asia/Kolkata. Used with Luxon for local show times, cutoffs and display.
    timezone: { type: DataTypes.STRING(64), allowNull: false },
  },
  { sequelize, tableName: 'theatres', modelName: 'Theatre' },
);
