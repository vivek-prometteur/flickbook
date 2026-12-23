import { api } from '@/lib/axios';

// Customer payments (S7-03 to S7-05). The server decides amounts and whether a payment
// succeeded; the browser only opens Checkout and reports what Checkout said.

/**
 * Starts (or resumes) paying for a reservation. Idempotent per reservation on the server: while
 * a payment is open, the same payment and Razorpay order come back.
 * @returns {Promise<{ payment: object, checkout: { keyId: string, orderId: string,
 *   amountPaise: number, currency: string } }>}
 */
export async function createPaymentOrder(reservationId) {
  const { data } = await api.post('/payments/orders', { reservationId });
  return data.data;
}

/**
 * Passes what Razorpay Checkout returned to the server (S7-05). Only a hint: the server checks
 * the signature itself and never creates a booking from this call; the payment's status
 * (getPayment) is what counts.
 * @param {{ paymentId: string, razorpayOrderId: string, razorpayPaymentId: string,
 *   razorpaySignature: string }} params paymentId is ours.
 */
export async function verifyPayment({
  paymentId,
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
}) {
  await api.post('/payments/verify', {
    paymentId,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  });
}

export async function getPayment(paymentId) {
  const { data } = await api.get(`/payments/${paymentId}`);
  return data.data.payment;
}
