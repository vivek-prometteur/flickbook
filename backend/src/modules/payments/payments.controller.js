import * as paymentsService from './payments.service.js';
import * as paymentWebhooks from './payments.webhooks.js';

/** Razorpay webhook (S7-06): req.body is the raw Buffer (express.raw on this route only). */
export async function receiveWebhook(req, res) {
  const { duplicate } = await paymentWebhooks.receiveWebhook({
    rawBody: req.body,
    signature: req.get('x-razorpay-signature'),
    eventIdHeader: req.get('x-razorpay-event-id'),
  });
  res.json({ data: { received: true, duplicate } });
}

export async function createOrder(req, res) {
  const { created, payment, checkout } = await paymentsService.createPaymentOrder({
    userId: req.auth.userId,
    reservationId: req.valid.body.reservationId,
  });
  res.status(created ? 201 : 200).json({ data: { payment, checkout } });
}

export async function verify(req, res) {
  const payment = await paymentsService.verifyPayment({
    userId: req.auth.userId,
    ...req.valid.body,
  });
  res.json({ data: { payment } });
}

export async function get(req, res) {
  const payment = await paymentsService.getPayment({
    userId: req.auth.userId,
    paymentId: req.valid.params.paymentId,
  });
  res.json({ data: { payment } });
}
