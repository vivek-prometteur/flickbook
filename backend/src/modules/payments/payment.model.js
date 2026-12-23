import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Payment gateways (CHECK payments_gateway_chk); one in v1. */
export const PaymentGateway = Object.freeze({ RAZORPAY: 'RAZORPAY' });

/**
 * Stored payment states (spec §11.4; CHECK payments_status_chk). Allowed transitions come with
 * the state machine (S7-02).
 */
export const PaymentStatus = Object.freeze({
  CREATED: 'CREATED',
  PENDING: 'PENDING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  REQUIRES_RECONCILIATION: 'REQUIRES_RECONCILIATION',
});

/** Who recorded a payment event (CHECK payment_events_source_chk). */
export const PaymentEventSource = Object.freeze({
  API: 'API',
  VERIFY: 'VERIFY',
  WEBHOOK: 'WEBHOOK',
  RECONCILIATION: 'RECONCILIATION',
  SYSTEM: 'SYSTEM',
});

/** Processing state of a stored webhook (CHECK webhook_events_status_chk). */
export const WebhookEventStatus = Object.freeze({
  RECEIVED: 'RECEIVED',
  PROCESSED: 'PROCESSED',
  IGNORED: 'IGNORED',
  FAILED: 'FAILED',
});

/** Where webhook_events.event_id came from (R8). */
export const WebhookEventIdSource = Object.freeze({
  HEADER: 'HEADER', // x-razorpay-event-id
  BODY_HASH: 'BODY_HASH', // 'sha256:<hex of the raw body>' when the header is missing
});

/**
 * Schema mapping for payments (migration 20261223200000): one payment attempt (gateway order)
 * for one reservation, amounts in paise. Constraints live in the database.
 */
export class Payment extends Model {}

Payment.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    reservationId: { type: DataTypes.UUID, allowNull: false },
    gateway: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: PaymentGateway.RAZORPAY,
    },
    gatewayOrderId: { type: DataTypes.STRING(64), allowNull: true },
    gatewayPaymentId: { type: DataTypes.STRING(64), allowNull: true },
    status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: PaymentStatus.CREATED },
    subtotalPaise: { type: DataTypes.INTEGER, allowNull: false },
    feePaise: { type: DataTypes.INTEGER, allowNull: false },
    taxPaise: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    amountPaise: { type: DataTypes.INTEGER, allowNull: false },
    currency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'INR' },
  },
  { sequelize, tableName: 'payments', modelName: 'Payment' },
);

/**
 * One entry in a payment's history (migration 20261223200000). Append-only: the database
 * rejects UPDATE. No PII in details.
 */
export class PaymentEvent extends Model {}

PaymentEvent.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    paymentId: { type: DataTypes.UUID, allowNull: false },
    webhookEventId: { type: DataTypes.UUID, allowNull: true },
    source: { type: DataTypes.STRING(20), allowNull: false },
    eventType: { type: DataTypes.STRING(64), allowNull: false },
    fromStatus: { type: DataTypes.STRING(30), allowNull: true },
    toStatus: { type: DataTypes.STRING(30), allowNull: true },
    gatewayPaymentId: { type: DataTypes.STRING(64), allowNull: true },
    amountPaise: { type: DataTypes.INTEGER, allowNull: true },
    currency: { type: DataTypes.CHAR(3), allowNull: true },
    details: { type: DataTypes.JSONB, allowNull: true },
  },
  { sequelize, tableName: 'payment_events', modelName: 'PaymentEvent', updatedAt: false },
);

/**
 * A gateway webhook with a valid signature (migration 20261223200000); UNIQUE (gateway,
 * event_id) deduplicates deliveries (R8). payload holds customer PII (cleared by D14, S11).
 */
export class WebhookEvent extends Model {}

WebhookEvent.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    gateway: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: PaymentGateway.RAZORPAY,
    },
    eventId: { type: DataTypes.STRING(128), allowNull: false },
    eventIdSource: { type: DataTypes.STRING(10), allowNull: false },
    eventType: { type: DataTypes.STRING(64), allowNull: false },
    payload: { type: DataTypes.JSONB, allowNull: false },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: WebhookEventStatus.RECEIVED,
    },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    lastError: { type: DataTypes.STRING(500), allowNull: true },
    processedAt: { type: DataTypes.DATE, allowNull: true },
  },
  { sequelize, tableName: 'webhook_events', modelName: 'WebhookEvent' },
);
