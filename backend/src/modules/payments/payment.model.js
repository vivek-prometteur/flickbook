import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';

/** Payment gateways (CHECK payments_gateway_chk); one in v1. */
export const PaymentGateway = Object.freeze({ RAZORPAY: 'RAZORPAY' });

/** Stored payment states (spec §11.4; CHECK payments_status_chk). */
export const PaymentStatus = Object.freeze({
  CREATED: 'CREATED', // row written, gateway order not created yet
  PENDING: 'PENDING', // gateway order exists, waiting for the customer / capture
  SUCCEEDED: 'SUCCEEDED', // captured and verified (amount, currency)
  FAILED: 'FAILED', // the gateway reported a failed attempt (a later one may still capture)
  CANCELLED: 'CANCELLED', // abandoned by us (reservation ended) before any capture was seen
  REQUIRES_RECONCILIATION: 'REQUIRES_RECONCILIATION', // ambiguous or mismatched; never guessed
});

const S = PaymentStatus;

/**
 * Allowed status changes, the only place they are defined (S7-02, spec §11.4, CLAUDE.md §4.9).
 * Gateway events arrive at least once and out of order (Razorpay docs), and a failed attempt can
 * be followed by a capture on the same order, so:
 * - nothing returns to CREATED or PENDING, and SUCCEEDED is final: a late payment.failed can
 *   never undo a capture (refunds have their own lifecycle);
 * - FAILED and CANCELLED can still become SUCCEEDED: a capture means money moved, and the status
 *   must say so; Sprint 8 then refunds a capture for an ended reservation (D5, R7);
 * - REQUIRES_RECONCILIATION is left only by resolving it (SUCCEEDED, FAILED or CANCELLED).
 * Amount, currency, ownership and reservation rules belong to the services that make the change.
 */
const PaymentTransitions = Object.freeze({
  [S.CREATED]: Object.freeze([S.PENDING, S.FAILED, S.CANCELLED, S.REQUIRES_RECONCILIATION]),
  [S.PENDING]: Object.freeze([S.SUCCEEDED, S.FAILED, S.CANCELLED, S.REQUIRES_RECONCILIATION]),
  [S.FAILED]: Object.freeze([S.SUCCEEDED, S.REQUIRES_RECONCILIATION]),
  [S.CANCELLED]: Object.freeze([S.SUCCEEDED, S.REQUIRES_RECONCILIATION]),
  [S.REQUIRES_RECONCILIATION]: Object.freeze([S.SUCCEEDED, S.FAILED, S.CANCELLED]),
  [S.SUCCEEDED]: Object.freeze([]),
});

/** What to do with a requested status change (decidePaymentTransition). */
export const TransitionDecision = Object.freeze({
  APPLY: 'APPLY', // allowed: write the new status
  NOOP: 'NOOP', // already in that status (duplicate delivery): write nothing
  IGNORE: 'IGNORE', // stale or backwards (out-of-order event): record it, change nothing
});

function assertKnownStatus(status) {
  if (!Object.hasOwn(PaymentTransitions, status)) {
    throw new Error(`Unknown payment status: ${status}`);
  }
}

/** @param {string} status @returns {boolean} true for a known status nothing can leave. */
export function isFinalPaymentStatus(status) {
  return PaymentTransitions[status]?.length === 0;
}

/** @param {string} from @param {string} to */
export function canTransitionPayment(from, to) {
  return PaymentTransitions[from]?.includes(to) ?? false;
}

/**
 * For gateway-driven changes (webhooks, verify, reconciliation) on a payment row the caller has
 * locked: out-of-order and duplicate events are normal there, so they never throw.
 * Unknown statuses are a programming error and do throw.
 * @param {string} from Current status. @param {string} to Status the event implies.
 * @returns {'APPLY' | 'NOOP' | 'IGNORE'}
 */
export function decidePaymentTransition(from, to) {
  assertKnownStatus(from);
  assertKnownStatus(to);
  if (from === to) return TransitionDecision.NOOP;
  return canTransitionPayment(from, to) ? TransitionDecision.APPLY : TransitionDecision.IGNORE;
}

/**
 * For changes our own code requests (API, admin, system) on a locked payment row.
 * - Allowed edge → true: the caller writes the new status.
 * - Same status → false: already done, the caller writes nothing and reports success.
 * - Anything else → throws 409 PAYMENT_STATE_CONFLICT, nothing changes.
 * @param {string} from @param {string} to
 * @returns {boolean}
 */
export function checkPaymentTransition(from, to) {
  const decision = decidePaymentTransition(from, to);
  if (decision === TransitionDecision.APPLY) return true;
  if (decision === TransitionDecision.NOOP) return false;
  throw new AppError({
    code: ErrorCodes.PAYMENT_STATE_CONFLICT,
    status: 409,
    message: `Payment is ${from} and cannot become ${to}.`,
  });
}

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
 * for one reservation, amounts in paise. bookingId (migration 20261224100000, R1) is null until
 * this payment confirms a booking. Constraints live in the database.
 */
export class Payment extends Model {}

Payment.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    reservationId: { type: DataTypes.UUID, allowNull: false },
    bookingId: { type: DataTypes.UUID, allowNull: true },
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
    // S8-06: checks with Razorpay so far and when the next is due (null = never checked).
    reconcileAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    nextReconcileAt: { type: DataTypes.DATE, allowNull: true },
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
