import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/**
 * Schema mapping for the cities table (migration 20261216200000). Constraints live in the
 * database; this model only maps columns.
 */
export class City extends Model {}

City.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    name: { type: DataTypes.STRING(100), allowNull: false },
    state: { type: DataTypes.STRING(100), allowNull: false },
  },
  { sequelize, tableName: 'cities', modelName: 'City' },
);
