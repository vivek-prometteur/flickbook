import { PaymentStatus } from './payment.model.js';

/**
 * What Razorpay's record of a payment means for ours (S7-05 verify, S7-06 webhook). Only a
 * capture of exactly our amount and currency on our order is SUCCEEDED; anything unexpected is
 * never guessed (CLAUDE.md §4.7): REQUIRES_RECONCILIATION. `to` null = nothing to change yet
 * (authorized or created: the capture or failure comes later).
 * @param {{ gatewayOrderId: string, amountPaise: number, currency: string }} payment ours
 * @param {{ orderId: string | null, status: string, amountPaise: number, currency: string }}
 *   gatewayPayment Razorpay's payment entity, mapped (status: created | authorized | captured |
 *   refunded | failed).
 * @param {string} prefix event type prefix, e.g. 'verify' or 'webhook'
 * @returns {{ to: string | null, eventType: string, mismatch: boolean }}
 */
export function outcomeOfGatewayPayment(payment, gatewayPayment, prefix) {
  const event = (name) => `${prefix}.${name}`.slice(0, 64);
  if (gatewayPayment.orderId !== payment.gatewayOrderId) {
    return {
      to: PaymentStatus.REQUIRES_RECONCILIATION,
      eventType: event('order_mismatch'),
      mismatch: true,
    };
  }
  switch (gatewayPayment.status) {
    case 'captured':
      if (
        gatewayPayment.amountPaise !== payment.amountPaise ||
        gatewayPayment.currency !== payment.currency
      ) {
        return {
          to: PaymentStatus.REQUIRES_RECONCILIATION,
          eventType: event('amount_mismatch'),
          mismatch: true,
        };
      }
      return { to: PaymentStatus.SUCCEEDED, eventType: event('captured'), mismatch: false };
    case 'failed':
      return { to: PaymentStatus.FAILED, eventType: event('failed'), mismatch: false };
    case 'refunded':
      // Captured and refunded without a refund of ours: a person must look at it.
      return {
        to: PaymentStatus.REQUIRES_RECONCILIATION,
        eventType: event('refunded'),
        mismatch: false,
      };
    default:
      return { to: null, eventType: event(String(gatewayPayment.status)), mismatch: false };
  }
}
