import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/**
 * Stored reservation states (spec §11.2; CHECK reservations_status_chk). The transition map
 * comes in S5-02. An ACTIVE reservation past expires_at is treated as expired at request time
 * (S5-08), before the sweeper marks it EXPIRED.
 */
export const ReservationStatus = Object.freeze({
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
  CONFIRMED: 'CONFIRMED',
});

/**
 * Schema mapping for reservations (migration 20261222100000): one user's temporary hold on
 * seats of one show. Constraints live in the database; this model only maps columns.
 */
export class Reservation extends Model {}

Reservation.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    reference: { type: DataTypes.STRING(20), allowNull: false },
    userId: { type: DataTypes.UUID, allowNull: false },
    showId: { type: DataTypes.UUID, allowNull: false },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: ReservationStatus.ACTIVE,
    },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
  },
  { sequelize, tableName: 'reservations', modelName: 'Reservation' },
);

/**
 * One seat of a reservation (migration 20261222100000) with its price snapshot in paise (R10),
 * copied from show_seats.price_paise when the hold is made.
 */
export class ReservationSeat extends Model {}

ReservationSeat.init(
  {
    reservationId: { type: DataTypes.UUID, primaryKey: true },
    showSeatId: { type: DataTypes.UUID, primaryKey: true },
    showId: { type: DataTypes.UUID, allowNull: false },
    pricePaise: { type: DataTypes.INTEGER, allowNull: false },
  },
  { sequelize, tableName: 'reservation_seats', modelName: 'ReservationSeat' },
);
