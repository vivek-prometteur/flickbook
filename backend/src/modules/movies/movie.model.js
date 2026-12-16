import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** ISO 639-1 codes allowed in movies.language (CHECK movies_language_chk). */
export const Languages = Object.freeze([
  'en',
  'hi',
  'ta',
  'te',
  'ml',
  'kn',
  'bn',
  'mr',
  'gu',
  'pa',
  'or',
]);

/** CBFC certificates allowed in movies.certification (CHECK movies_certification_chk). */
export const Certifications = Object.freeze(['U', 'UA', 'UA 7+', 'UA 13+', 'UA 16+', 'A', 'S']);

/** Derived catalogue status; only ARCHIVED is stored (as archived_at). */
export const MovieStatus = Object.freeze({
  UPCOMING: 'UPCOMING',
  ACTIVE: 'ACTIVE',
  ARCHIVED: 'ARCHIVED',
});

/**
 * Schema mapping for the movies table (migration 20261216100000). Constraints live in the
 * database; this model only maps columns.
 */
export class Movie extends Model {}

Movie.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    title: { type: DataTypes.STRING(200), allowNull: false },
    description: { type: DataTypes.STRING(5000) },
    language: { type: DataTypes.STRING(2), allowNull: false },
    durationMinutes: { type: DataTypes.SMALLINT, allowNull: false },
    // DATEONLY maps to Postgres date and reads back as a 'YYYY-MM-DD' string (no timezone).
    releaseDate: { type: DataTypes.DATEONLY, allowNull: false },
    certification: { type: DataTypes.STRING(10), allowNull: false },
    posterUrl: { type: DataTypes.STRING(2048) },
    archivedAt: { type: DataTypes.DATE },
  },
  { sequelize, tableName: 'movies', modelName: 'Movie' },
);
