import * as paymentsService from './payments.service.js';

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
