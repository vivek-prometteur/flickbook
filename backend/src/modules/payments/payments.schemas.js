import { z } from 'zod';

/** POST /payments/orders body: the caller's reservation to pay for. Amounts are never sent. */
export const createPaymentOrderBodySchema = z.object({ reservationId: z.uuid() });

/**
 * POST /payments/verify body: what Razorpay Checkout handed the browser, plus our payment id.
 * Format checks only; the signature is checked by the service.
 */
export const verifyPaymentBodySchema = z.object({
  paymentId: z.uuid(),
  razorpayOrderId: z.string().regex(/^order_[A-Za-z0-9]{1,40}$/),
  razorpayPaymentId: z.string().regex(/^pay_[A-Za-z0-9]{1,40}$/),
  razorpaySignature: z.string().regex(/^[0-9a-fA-F]{64}$/),
});

/** GET /payments/:paymentId path. */
export const paymentIdParamsSchema = z.object({ paymentId: z.uuid() });
