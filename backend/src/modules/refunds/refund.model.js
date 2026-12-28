import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Stored refund states (CHECK refunds_status_chk). The transitions come with S9-01. */
export const RefundStatus = Object.freeze({
  PENDING: 'PENDING', // owed, not sent to the gateway yet
  PROCESSING: 'PROCESSING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  REQUIRES_RECONCILIATION: 'REQUIRES_RECONCILIATION',
});

/** Why the money goes back (CHECK refunds_reason_chk). */
export const RefundReason = Object.freeze({
  LATE_PAYMENT: 'LATE_PAYMENT', // captured after the hold expired or was cancelled (D5, R7)
  DUPLICATE_PAYMENT: 'DUPLICATE_PAYMENT', // another payment already paid for this reservation
  SHOW_NOT_SCHEDULED: 'SHOW_NOT_SCHEDULED', // the show was cancelled before the confirmation
  BOOKING_FAILED: 'BOOKING_FAILED', // our own data did not add up; should never happen
});

/**
 * Schema mapping for refunds (migration 20261228100000): the refund of one captured payment, at
 * most one per payment, amount in paise. Constraints live in the database.
 */
export class Refund extends Model {}

Refund.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    paymentId: { type: DataTypes.UUID, allowNull: false },
    amountPaise: { type: DataTypes.INTEGER, allowNull: false },
    currency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'INR' },
    reason: { type: DataTypes.STRING(30), allowNull: false },
    status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: RefundStatus.PENDING },
  },
  { sequelize, tableName: 'refunds', modelName: 'Refund' },
);
