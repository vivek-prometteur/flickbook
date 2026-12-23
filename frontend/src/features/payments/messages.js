// Messages for payment error codes (S7-03, S7-04), shown via errorMessage().
export const paymentMessages = {
  RESERVATION_NOT_ACTIVE: 'This hold has ended, so it can no longer be paid for.',
  RESERVATION_EXPIRING_SOON:
    'Your hold is about to run out, too late to start a payment. Pick your seats again.',
  RESERVATION_NOT_FOUND: 'This hold no longer exists.',
  PAYMENT_IN_PROGRESS: 'Your payment is being set up. Please wait a moment and try again.',
  PAYMENT_GATEWAY_ERROR: 'The payment could not be started. Please try again.',
  PAYMENT_GATEWAY_UNAVAILABLE: 'Payments are unavailable right now. Please try again shortly.',
  PAYMENT_NOT_FOUND: 'This payment could not be found.',
  RESOURCE_BUSY: 'The system is busy. Please try again in a moment.',
};

export const CHECKOUT_LOAD_FAILED_TEXT =
  'The payment window could not be loaded. Check your connection and try again.';

/** What a payment's stored status means for the customer. Only the server sets the status. */
export const paymentStatusText = {
  CREATED: 'Setting up your payment…',
  PENDING: 'Confirming your payment with the bank…',
  SUCCEEDED: 'Payment received. Your booking is being confirmed.',
  // A failure report does not prove no charge happened (spec §9.1), so promise nothing more.
  FAILED: 'The payment did not go through. If money was taken anyway, it will be refunded.',
  CANCELLED: 'This payment was cancelled.',
  REQUIRES_RECONCILIATION:
    'We are checking this payment with the bank. If money was taken, it will be confirmed or refunded.',
};
