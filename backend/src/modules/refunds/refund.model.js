import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { decideTransition } from '../../shared/utils/stateTransitions.js';

/** Stored refund states (spec §11.5; CHECK refunds_status_chk). */
export const RefundStatus = Object.freeze({
  PENDING: 'PENDING', // owed, not sent to the gateway yet
  PROCESSING: 'PROCESSING', // being sent, or accepted by the gateway and not finished
  SUCCEEDED: 'SUCCEEDED', // the gateway processed it
  FAILED: 'FAILED', // the gateway refused it or could not process it; the money is still owed
  REQUIRES_RECONCILIATION: 'REQUIRES_RECONCILIATION', // retries used up or unclear; never guessed
});

const S = RefundStatus;

/**
 * Allowed status changes, the only place they are defined (S9-01, spec §11.5, CLAUDE.md §4.9).
 * - PENDING only becomes PROCESSING, written before the gateway call: a crash during the call
 *   leaves a row that says the refund may have been sent. Nothing returns to PENDING.
 * - SUCCEEDED is final ("processed" is Razorpay's final state, docs checked 2026-12-29): a late
 *   refund.failed or refund.created cannot undo it, and it is never sent again.
 * - FAILED still owes the money, so it is not final: it is retried on the same row (PROCESSING)
 *   or handed to a person. It can also become SUCCEEDED, because events arrive out of order and
 *   Razorpay does not document "failed" as final.
 * - REQUIRES_RECONCILIATION is left by an answer from the gateway or by sending it again.
 */
const RefundTransitions = Object.freeze({
  [S.PENDING]: Object.freeze([S.PROCESSING]),
  [S.PROCESSING]: Object.freeze([S.SUCCEEDED, S.FAILED, S.REQUIRES_RECONCILIATION]),
  [S.FAILED]: Object.freeze([S.PROCESSING, S.SUCCEEDED, S.REQUIRES_RECONCILIATION]),
  [S.REQUIRES_RECONCILIATION]: Object.freeze([S.PROCESSING, S.SUCCEEDED, S.FAILED]),
  [S.SUCCEEDED]: Object.freeze([]),
});

/**
 * For every refund status change (worker, webhooks, reconciliation), on a row the caller has
 * locked. Duplicate and out-of-order events are normal there, so they never throw; an unknown
 * status does.
 * @param {string} from Current status. @param {string} to Status the event implies.
 * @returns {'APPLY' | 'NOOP' | 'IGNORE'}
 */
export function decideRefundTransition(from, to) {
  return decideTransition(RefundTransitions, 'refund', from, to);
}

/** Who recorded a refund event (CHECK refund_events_source_chk). */
export const RefundEventSource = Object.freeze({
  SYSTEM: 'SYSTEM',
  WORKER: 'WORKER',
  WEBHOOK: 'WEBHOOK',
  RECONCILIATION: 'RECONCILIATION',
  ADMIN: 'ADMIN',
});

/** Why the money goes back (CHECK refunds_reason_chk). */
export const RefundReason = Object.freeze({
  LATE_PAYMENT: 'LATE_PAYMENT', // captured after the hold expired or was cancelled (D5, R7)
  DUPLICATE_PAYMENT: 'DUPLICATE_PAYMENT', // another payment already paid for this reservation
  SHOW_NOT_SCHEDULED: 'SHOW_NOT_SCHEDULED', // the show was cancelled before the confirmation
  BOOKING_FAILED: 'BOOKING_FAILED', // our own data did not add up; should never happen
  BOOKING_CANCELLED: 'BOOKING_CANCELLED', // the customer cancelled (subtotal only, D8)
  SHOW_CANCELLED: 'SHOW_CANCELLED', // an admin cancelled the show of a booking (fee included, D10)
  ADMIN_REFUND: 'ADMIN_REFUND', // an admin cancelled the booking and refunded it (S11-06)
});

/**
 * Schema mapping for refunds (migrations 20261228100000, 20261229100000, 20261229200000,
 * 20261229300000): the refund of one captured payment, at most one per payment, amount in paise. Constraints live in
 * the database.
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
    gatewayRefundId: { type: DataTypes.STRING(64), allowNull: true }, // rfnd_..., once known
    // S9-03: calls to the gateway started so far, and when the next one is due.
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    // S9-04: checks with Razorpay so far and when the next is due (null = never checked).
    reconcileAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    nextReconcileAt: { type: DataTypes.DATE, allowNull: true },
  },
  { sequelize, tableName: 'refunds', modelName: 'Refund' },
);

/**
 * One entry in a refund's history (migrations 20261229200000, 20261229300000). Append-only: the database rejects
 * UPDATE. No PII in details.
 */
export class RefundEvent extends Model {}

RefundEvent.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    refundId: { type: DataTypes.UUID, allowNull: false },
    webhookEventId: { type: DataTypes.UUID, allowNull: true },
    source: { type: DataTypes.STRING(20), allowNull: false },
    eventType: { type: DataTypes.STRING(64), allowNull: false },
    fromStatus: { type: DataTypes.STRING(30), allowNull: true },
    toStatus: { type: DataTypes.STRING(30), allowNull: true },
    gatewayRefundId: { type: DataTypes.STRING(64), allowNull: true },
    details: { type: DataTypes.JSONB, allowNull: true },
  },
  { sequelize, tableName: 'refund_events', modelName: 'RefundEvent', updatedAt: false },
);
