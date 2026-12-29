import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** What the email says (CHECK notifications_type_chk); one template each. */
export const NotificationType = Object.freeze({
  BOOKING_CONFIRMED: 'BOOKING_CONFIRMED', // data { bookingId }
  SHOW_CANCELLED: 'SHOW_CANCELLED', // data { bookingId, refundId }
  SHOW_RESCHEDULED: 'SHOW_RESCHEDULED', // data { bookingId, previousStartTime, startTime }
  REFUND_INITIATED: 'REFUND_INITIATED', // data { refundId }
  REFUND_COMPLETED: 'REFUND_COMPLETED', // data { refundId }
});

/** Delivery state (CHECK notifications_status_chk). Only PENDING ever changes. */
export const NotificationStatus = Object.freeze({
  PENDING: 'PENDING',
  SENT: 'SENT', // the mail server accepted it
  FAILED: 'FAILED', // attempts used up
  SKIPPED: 'SKIPPED', // no longer true when it was due to be sent
});

/** Schema mapping for notifications (migration 20261229600000). Constraints live in the database. */
export class Notification extends Model {}

Notification.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    userId: { type: DataTypes.UUID, allowNull: false },
    type: { type: DataTypes.STRING(40), allowNull: false },
    dedupeKey: { type: DataTypes.STRING(120), allowNull: false },
    data: { type: DataTypes.JSONB, allowNull: false },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: NotificationStatus.PENDING,
    },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    lastError: { type: DataTypes.STRING(200), allowNull: true },
    sentAt: { type: DataTypes.DATE, allowNull: true },
  },
  { sequelize, tableName: 'notifications', modelName: 'Notification' },
);
