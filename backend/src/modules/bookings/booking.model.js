import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { decideTransition } from '../../shared/utils/stateTransitions.js';

/**
 * Stored booking states (CHECK bookings_status_chk). A booking is created CONFIRMED. "Completed"
 * is derived from the show's status, never stored (spec §11.3).
 */
export const BookingStatus = Object.freeze({
  CONFIRMED: 'CONFIRMED',
  CANCELLED: 'CANCELLED',
});

/** Allowed status changes, the only place they are defined (S9-02): a cancellation is final. */
const BookingTransitions = Object.freeze({
  [BookingStatus.CONFIRMED]: Object.freeze([BookingStatus.CANCELLED]),
  [BookingStatus.CANCELLED]: Object.freeze([]),
});

/**
 * For a booking row the caller has locked.
 * @param {string} from @param {string} to
 * @returns {'APPLY' | 'NOOP' | 'IGNORE'}
 */
export function decideBookingTransition(from, to) {
  return decideTransition(BookingTransitions, 'booking', from, to);
}

/** State of one booked seat (CHECK booking_seats_status_chk); changes with its booking. */
export const BookingSeatStatus = Object.freeze({
  CONFIRMED: 'CONFIRMED',
  CANCELLED: 'CANCELLED',
});

/**
 * Schema mapping for bookings (migration 20261224100000): one confirmed purchase, made from
 * exactly one reservation, amounts in paise (R12). Constraints live in the database.
 */
export class Booking extends Model {}

Booking.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    reference: { type: DataTypes.STRING(20), allowNull: false },
    reservationId: { type: DataTypes.UUID, allowNull: false },
    userId: { type: DataTypes.UUID, allowNull: false },
    showId: { type: DataTypes.UUID, allowNull: false },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: BookingStatus.CONFIRMED,
    },
    subtotalPaise: { type: DataTypes.INTEGER, allowNull: false },
    feePaise: { type: DataTypes.INTEGER, allowNull: false },
    taxPaise: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    totalPaise: { type: DataTypes.INTEGER, allowNull: false },
    currency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'INR' },
  },
  { sequelize, tableName: 'bookings', modelName: 'Booking' },
);

/**
 * One seat of a booking (migration 20261224100000) with its label, category and price as sold.
 * showSeatId is null only on a cancelled line whose show inventory was rebuilt since (S4-11).
 */
export class BookingSeat extends Model {}

BookingSeat.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    bookingId: { type: DataTypes.UUID, allowNull: false },
    showId: { type: DataTypes.UUID, allowNull: false },
    showSeatId: { type: DataTypes.UUID, allowNull: true },
    rowLabel: { type: DataTypes.STRING(2), allowNull: false },
    seatNumber: { type: DataTypes.SMALLINT, allowNull: false },
    category: { type: DataTypes.STRING(20), allowNull: false },
    pricePaise: { type: DataTypes.INTEGER, allowNull: false },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: BookingSeatStatus.CONFIRMED,
    },
  },
  { sequelize, tableName: 'booking_seats', modelName: 'BookingSeat' },
);
