import express, { Router } from 'express';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import * as paymentsController from './payments.controller.js';
import {
  createPaymentOrderBodySchema,
  paymentIdParamsSchema,
  verifyPaymentBodySchema,
} from './payments.schemas.js';

/**
 * Customer payments, mounted at /api/v1/payments. Bearer auth, so no CSRF check.
 * POST /orders (S7-03) is idempotent per reservation by itself (one open payment per
 * reservation, enforced in PostgreSQL), so it needs no Idempotency-Key; it is rate limited per
 * user because each new attempt calls the gateway.
 * POST /verify (S7-05) checks what Razorpay Checkout returned (signature, then the gateway's own
 * record) and may update the payment; it never creates a booking. Naturally idempotent; rate
 * limited per user because it calls the gateway.
 * GET /:paymentId (S7-04) returns the caller's own payment as stored; the checkout page polls it
 * and shows only what the server says.
 */
export function paymentsRoutes() {
  const router = Router();
  router.post(
    '/orders',
    authenticate,
    authorize(Roles.CUSTOMER),
    createRateLimiter({
      name: 'payments:orders:user',
      limit: env.PAYMENT_ORDER_RATE_LIMIT,
      windowSeconds: env.PAYMENT_ORDER_RATE_LIMIT_WINDOW_SECONDS,
      keyBy: 'user',
    }),
    validate({ body: createPaymentOrderBodySchema }),
    paymentsController.createOrder,
  );
  router.post(
    '/verify',
    authenticate,
    authorize(Roles.CUSTOMER),
    createRateLimiter({
      name: 'payments:verify:user',
      limit: env.PAYMENT_VERIFY_RATE_LIMIT,
      windowSeconds: env.PAYMENT_VERIFY_RATE_LIMIT_WINDOW_SECONDS,
      keyBy: 'user',
    }),
    validate({ body: verifyPaymentBodySchema }),
    paymentsController.verify,
  );
  router.get(
    '/:paymentId',
    authenticate,
    authorize(Roles.CUSTOMER),
    validate({ params: paymentIdParamsSchema }),
    paymentsController.get,
  );
  return router;
}

/**
 * Gateway webhooks, mounted at /api/v1/webhooks BEFORE express.json() (app.js), so this is the
 * only route that gets the raw body: the signature is an HMAC of the exact bytes received.
 * Any content type is read raw (the signature decides, not the header); 100 kB limit like JSON.
 * No auth and no rate limit: the signature is the authentication, and the work done before it
 * is checked is one HMAC.
 */
export function paymentWebhookRoutes() {
  const router = Router();
  router.post(
    '/razorpay',
    express.raw({ type: () => true, limit: '100kb' }),
    paymentsController.receiveWebhook,
  );
  return router;
}
