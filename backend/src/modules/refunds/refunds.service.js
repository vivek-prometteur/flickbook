import * as outboxService from '../outbox/outbox.service.js';
import { RefundEventSource, RefundStatus } from './refund.model.js';
import * as refundsRepository from './refunds.repository.js';

export { RefundReason } from './refund.model.js';

/**
 * Records that a captured payment must be refunded in full, convenience fee included: the
 * customer got nothing for it (D5; D8 keeps the fee only when a booking is cancelled).
 * Otherwise as requestRefund.
 * @param {{ payment: { id: string, reservationId: string, amountPaise: number,
 *   currency: string }, reason: string }} params
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string }>}
 */
export function requestFullRefund({ payment, reason }, transaction) {
  return requestRefund({ payment, amountPaise: payment.amountPaise, reason }, transaction);
}

/**
 * Records that `amountPaise` of a captured payment goes back to the customer. Writes the PENDING
 * refund, its first history row and its outbox event in the caller's transaction, which holds the payment row lock. No
 * gateway call here (CLAUDE.md §4.3): the refund worker (S9-03) sends it. The amount comes from
 * the policy (D5, D8, D10), never from a client.
 * @param {{ payment: { id: string, reservationId: string, amountPaise: number,
 *   currency: string }, amountPaise: number, reason: string }} params
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string }>}
 */
export async function requestRefund({ payment, amountPaise, reason }, transaction) {
  if (amountPaise > payment.amountPaise) {
    throw new Error(`Refund of ${amountPaise} paise exceeds payment ${payment.id}`);
  }
  const refund = await refundsRepository.insertRefund(
    {
      paymentId: payment.id,
      amountPaise,
      currency: payment.currency,
      reason,
    },
    transaction,
  );
  await refundsRepository.insertRefundEvent(
    {
      refundId: refund.id,
      source: RefundEventSource.SYSTEM,
      eventType: 'refund.requested',
      toStatus: RefundStatus.PENDING,
    },
    transaction,
  );
  await outboxService.addEvent(
    {
      aggregateType: 'refund',
      aggregateId: refund.id,
      eventType: outboxService.OutboxEventType.REFUND_INITIATED,
      payload: {
        refundId: refund.id,
        paymentId: payment.id,
        reservationId: payment.reservationId,
      },
    },
    transaction,
  );
  return refund;
}

/**
 * True when the payment is refunded or being refunded: it can never pay for a booking again.
 * @param {string} paymentId
 * @param {import('sequelize').Transaction} transaction
 */
export async function hasRefund(paymentId, transaction) {
  return refundsRepository.existsForPayment(paymentId, transaction);
}

/**
 * What the customer may see of a payment's refund, or null without one (S8-09). The caller has
 * checked that the payment is the customer's.
 * @param {string} paymentId
 * @returns {Promise<{ status: string, reason: string, amountPaise: number } | null>}
 */
export async function getRefundOfPayment(paymentId) {
  return (await refundsRepository.findByPayment(paymentId)) ?? null;
}
