import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Stored show states (R16, spec §11.1; CHECK shows_status_chk). Bookability is derived. */
export const ShowStatus = Object.freeze({
  SCHEDULED: 'SCHEDULED',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED',
});

/**
 * Allowed status changes, the only place they are defined (CLAUDE.md §4.9). CANCELLED and
 * COMPLETED are final. Time rules (no COMPLETED before end_time, no cancel after start) belong
 * to the services that make the change.
 */
const ShowTransitions = Object.freeze({
  [ShowStatus.SCHEDULED]: Object.freeze([ShowStatus.CANCELLED, ShowStatus.COMPLETED]),
  [ShowStatus.CANCELLED]: Object.freeze([]),
  [ShowStatus.COMPLETED]: Object.freeze([]),
});

/** @param {string} from @param {string} to */
export function canTransitionShow(from, to) {
  return ShowTransitions[from]?.includes(to) ?? false;
}

/**
 * Schema mapping for the shows table (migration 20261217200000). Constraints live in the
 * database; this model only maps columns. `version` is bumped by the service on every edit
 * (S4-07), not by Sequelize's optimistic locking, so stale writes return a domain 409.
 */
export class Show extends Model {}

Show.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    movieId: { type: DataTypes.UUID, allowNull: false },
    screenId: { type: DataTypes.UUID, allowNull: false },
    startTime: { type: DataTypes.DATE, allowNull: false },
    endTime: { type: DataTypes.DATE, allowNull: false },
    blockedUntil: { type: DataTypes.DATE, allowNull: false },
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: ShowStatus.SCHEDULED },
    version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  },
  { sequelize, tableName: 'shows', modelName: 'Show' },
);

/** One seat category's price for one show (migration 20261217400000), in paise. */
export class ShowPrice extends Model {}

ShowPrice.init(
  {
    showId: { type: DataTypes.UUID, primaryKey: true },
    category: { type: DataTypes.STRING(20), primaryKey: true },
    pricePaise: { type: DataTypes.INTEGER, allowNull: false },
  },
  { sequelize, tableName: 'show_pricing', modelName: 'ShowPrice' },
);

/** Stored states of a show seat (CHECK show_seats_status_chk). */
export const ShowSeatStatus = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  RESERVED: 'RESERVED',
  BOOKED: 'BOOKED',
});

/**
 * One seat of one show (migration 20261217500000): the inventory row Sprint 5 locks and claims.
 * price_paise is the snapshot from show_pricing. reservationId (migration 20261222100000) names
 * the reservation holding (RESERVED) or confirmed for (BOOKED) the seat; null when AVAILABLE.
 * Status + reservationId together are the authoritative seat claim (R2).
 */
export class ShowSeat extends Model {}

ShowSeat.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    showId: { type: DataTypes.UUID, allowNull: false },
    seatId: { type: DataTypes.UUID, allowNull: false },
    pricePaise: { type: DataTypes.INTEGER, allowNull: false },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: ShowSeatStatus.AVAILABLE,
    },
    reservationId: { type: DataTypes.UUID, allowNull: true },
  },
  { sequelize, tableName: 'show_seats', modelName: 'ShowSeat' },
);
