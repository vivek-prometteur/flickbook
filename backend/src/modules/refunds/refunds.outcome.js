// What Razorpay's answer means for a refund, in one place (S9-04; spec 12.4.11, 12.4.12, 12.4.15;
// CLAUDE.md §4.9). The worker (S9-03), refund webhooks and reconciliation all go through here, so
// duplicate, late and out-of-order reports end the same way whoever brings them.
import { logger } from '../../config/logger.js';
import { TransitionDecision } from '../../shared/utils/stateTransitions.js';
import * as outboxService from '../outbox/outbox.service.js';
import { RefundEventSource, RefundStatus, decideRefundTransition } from './refund.model.js';
import * as refundsRepository from './refunds.repository.js';

/** Value of the `alert` field: what log-based alerting matches on (delivery: S12-05). */
export const REFUND_ALERT = 'REFUND_NEEDS_ATTENTION';

/** Same payment (the caller matched it), amount and currency. */
const sameMoney = (refund, gatewayRefund) =>
  gatewayRefund.amountPaise === refund.amountPaise && gatewayRefund.currency === refund.currency;

/**
 * Whether a Razorpay refund of the same payment is ours: sent by us (the receipt is our refund
 * id) or already recorded. One made by hand on the Dashboard counts only once ours waits for a
 * person, and only when it is processed and for exactly our amount: that person has paid it.
 */
export function isOurRefund(refund, gatewayRefund) {
  if (gatewayRefund.receipt === refund.id) return true;
  if (gatewayRefund.refundId === refund.gatewayRefundId) return true;
  return (
    refund.status === RefundStatus.REQUIRES_RECONCILIATION &&
    gatewayRefund.status === 'processed' &&
    sameMoney(refund, gatewayRefund)
  );
}

/**
 * Processed → SUCCEEDED; pending → PROCESSING; anything else needs a person: another amount, an
 * unknown status, or "failed", which Razorpay does not document as final, so sending a second
 * refund by ourselves could pay twice.
 * @returns {{ to: string, eventType: string, gatewayRefundId: string, details?: object }}
 */
export function outcomeOfGatewayRefund(refund, gatewayRefund) {
  const gatewayRefundId = gatewayRefund.refundId;
  const person = RefundStatus.REQUIRES_RECONCILIATION;
  if (!sameMoney(refund, gatewayRefund)) {
    const { amountPaise, currency } = gatewayRefund;
    return {
      to: person,
      eventType: 'gateway.mismatch',
      gatewayRefundId,
      details: { amountPaise, currency },
    };
  }
  switch (gatewayRefund.status) {
    case 'processed':
      return {
        to: RefundStatus.SUCCEEDED,
        eventType: 'gateway.processed',
        gatewayRefundId,
        details: gatewayRefund.receipt === refund.id ? undefined : { madeByHand: true },
      };
    case 'pending':
      return { to: RefundStatus.PROCESSING, eventType: 'gateway.pending', gatewayRefundId };
    case 'failed':
      return { to: person, eventType: 'gateway.failed', gatewayRefundId };
    default:
      return {
        to: person,
        eventType: 'gateway.unknown_status',
        gatewayRefundId,
        details: { status: String(gatewayRefund.status).slice(0, 50) },
      };
  }
}

/** True when the outcome tells something the locked row does not say yet. */
function isNews(current, { to, gatewayRefundId }) {
  const decision = decideRefundTransition(current.status, to);
  if (decision === TransitionDecision.IGNORE) return false;
  // "Accepted" about a refund we know was accepted is old: it may have failed since.
  if (to === RefundStatus.PROCESSING && gatewayRefundId === current.gatewayRefundId) return false;
  if (decision === TransitionDecision.APPLY) return true;
  return Boolean(gatewayRefundId) && !current.gatewayRefundId;
}

/**
 * Records Razorpay's answer on a refund the caller has locked: status, gateway id, history row
 * and, once completed, the outbox event. Nothing is written when it is no news.
 * @param {object} current the locked row
 * @param {{ to: string, eventType: string, gatewayRefundId?: string, details?: object }} outcome
 * @param {{ source: string, webhookEventId?: string }} origin
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<object | null>} the change, for announceRefundChange after the commit
 */
export async function applyRefundOutcome(current, outcome, origin, transaction) {
  if (!isNews(current, outcome)) return null;
  const { to, eventType, gatewayRefundId, details } = outcome;
  await refundsRepository.updateRefund(current.id, { status: to, gatewayRefundId }, transaction);
  await refundsRepository.insertRefundEvent(
    {
      refundId: current.id,
      source: origin.source,
      webhookEventId: origin.webhookEventId,
      eventType,
      fromStatus: current.status,
      toStatus: to === current.status ? null : to,
      gatewayRefundId,
      details,
    },
    transaction,
  );
  if (to === RefundStatus.SUCCEEDED) {
    await outboxService.addEvent(
      {
        aggregateType: 'refund',
        aggregateId: current.id,
        eventType: outboxService.OutboxEventType.REFUND_COMPLETED,
        payload: { refundId: current.id, paymentId: current.paymentId },
      },
      transaction,
    );
  }
  return {
    refundId: current.id,
    paymentId: current.paymentId,
    source: origin.source,
    from: current.status,
    to,
    eventType,
    gatewayRefundId,
    details,
  };
}

/**
 * Logs a change; REQUIRES_RECONCILIATION alerts, once. Call it after the commit: a rolled back or
 * repeated transaction must not alert.
 * @param {Awaited<ReturnType<typeof applyRefundOutcome>>} change
 */
export function announceRefundChange(change) {
  if (!change || change.from === change.to) return;
  if (change.to === RefundStatus.REQUIRES_RECONCILIATION) {
    logger.error({ alert: REFUND_ALERT, ...change }, 'Refund needs a person: it was not completed');
  } else if (change.to === RefundStatus.SUCCEEDED) {
    logger.info(change, 'Refund completed');
  }
}

/**
 * Applies a refund reported for one of our payments, by a webhook (then with its id) or by
 * reconciliation, in the caller's transaction. Locks our refund of that payment; there is at most one.
 * @param {{ paymentId: string, gatewayRefund: object, webhookEventId?: string }} report
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ ours: boolean, refundId?: string, change: object | null }>}
 */
export async function applyRefundReport({ paymentId, gatewayRefund, webhookEventId }, transaction) {
  const current = await refundsRepository.lockRefundByPayment(paymentId, transaction);
  if (!current || !isOurRefund(current, gatewayRefund)) return { ours: false, change: null };
  const change = await applyRefundOutcome(
    current,
    outcomeOfGatewayRefund(current, gatewayRefund),
    {
      source: webhookEventId ? RefundEventSource.WEBHOOK : RefundEventSource.RECONCILIATION,
      webhookEventId,
    },
    transaction,
  );
  return { ours: true, refundId: current.id, change };
}
