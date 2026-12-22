import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';

/**
 * Stored reservation states (spec §11.2; CHECK reservations_status_chk). An ACTIVE reservation
 * past expires_at is treated as expired at request time (S5-08), before the sweeper marks it
 * EXPIRED.
 */
export const ReservationStatus = Object.freeze({
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
  CONFIRMED: 'CONFIRMED',
});

/**
 * Allowed status changes, the only place they are defined (S5-02, spec §11.2, CLAUDE.md §4.9).
 * Only ACTIVE moves; EXPIRED, CANCELLED and CONFIRMED are final, so a delayed expiry job can
 * never undo a confirmation, and an expired or cancelled hold can never be confirmed. Time and
 * ownership rules (not past expires_at, owner only) belong to the services that make the change.
 */
const ReservationTransitions = Object.freeze({
  [ReservationStatus.ACTIVE]: Object.freeze([
    ReservationStatus.EXPIRED,
    ReservationStatus.CANCELLED,
    ReservationStatus.CONFIRMED,
  ]),
  [ReservationStatus.EXPIRED]: Object.freeze([]),
  [ReservationStatus.CANCELLED]: Object.freeze([]),
  [ReservationStatus.CONFIRMED]: Object.freeze([]),
});

/** @param {string} status @returns {boolean} true for a known status nothing can leave. */
export function isFinalReservationStatus(status) {
  return ReservationTransitions[status]?.length === 0;
}

/** @param {string} from @param {string} to */
export function canTransitionReservation(from, to) {
  return ReservationTransitions[from]?.includes(to) ?? false;
}

/**
 * Decides a requested status change for a reservation row the caller has locked.
 * - Allowed edge → returns true: the caller writes the new status.
 * - Repeat of a final state (EXPIRED → EXPIRED, CANCELLED → CANCELLED, CONFIRMED → CONFIRMED)
 *   → returns false: already done, the caller writes nothing and reports success, so duplicate
 *   expiry jobs, webhooks and DELETE retries are harmless (spec §11.2: terminal transitions are
 *   idempotent).
 * - Anything else (e.g. CONFIRMED → EXPIRED, EXPIRED → CONFIRMED, unknown status) → throws 409
 *   RESERVATION_STATE_CONFLICT, nothing changes.
 * @param {string} from Current status. @param {string} to Requested status.
 * @returns {boolean}
 */
export function checkReservationTransition(from, to) {
  if (canTransitionReservation(from, to)) return true;
  if (from === to && isFinalReservationStatus(from)) return false;
  throw new AppError({
    code: ErrorCodes.RESERVATION_STATE_CONFLICT,
    status: 409,
    message: `Reservation is ${from} and cannot become ${to}.`,
  });
}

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
