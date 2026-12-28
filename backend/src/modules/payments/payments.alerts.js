import { logger } from '../../config/logger.js';

/** Value of the `alert` field: what log-based alerting matches on (delivery: S12-05). */
export const PaymentAlert = Object.freeze({
  MISMATCH: 'PAYMENT_MISMATCH',
  // Two captures on one Razorpay order: the second must be refunded by hand.
  DOUBLE_CAPTURE: 'PAYMENT_DOUBLE_CAPTURE',
});

/**
 * Alerts operations that Razorpay's order, amount or currency differs from ours (S7-07): money
 * may have been taken for the wrong amount, so a person must look at it. An error log line with
 * a stable `alert` field; the lasting record is the payment_events row. Call it only after the
 * transaction that recorded the mismatch has committed. Ids and amounts only, no PII.
 * @param {{ paymentId: string, source: string, eventType: string, status: string,
 *   gatewayPaymentId?: string,
 *   expected: { orderId: string, amountPaise: number, currency: string },
 *   received: { orderId: string | null, amountPaise: number, currency: string } }} mismatch
 *   status: ours after the report (a SUCCEEDED payment stays SUCCEEDED).
 */
export function alertPaymentMismatch(mismatch) {
  logger.error(
    { alert: PaymentAlert.MISMATCH, ...mismatch },
    'Razorpay does not match our payment (order, amount or currency)',
  );
}
