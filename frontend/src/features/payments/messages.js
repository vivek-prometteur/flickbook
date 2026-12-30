// Messages for payment error codes (S7-03, S7-04), shown via errorMessage().
export const paymentMessages = {
  RESERVATION_NOT_ACTIVE:
    'Your hold has ended, so it can no longer be paid for. Pick your seats again.',
  RESERVATION_EXPIRING_SOON:
    'Your hold is about to run out, too late to start a payment. Release the seats on the show page and pick again.',
  RESERVATION_NOT_FOUND: 'This hold no longer exists. Pick your seats again.',
  PAYMENT_IN_PROGRESS: 'Your payment is being set up. Please wait a moment and try again.',
  PAYMENT_GATEWAY_ERROR:
    'The payment could not be started, and nothing was charged. Please try again.',
  PAYMENT_GATEWAY_UNAVAILABLE:
    'Payments are unavailable right now, and nothing was charged. Please try again in a moment.',
  PAYMENT_NOT_FOUND: 'This payment could not be found. Look for the booking under My bookings.',
  RESOURCE_BUSY: 'The system is busy. Please try again in a moment.',
};

export const CHECKOUT_LOAD_FAILED_TEXT =
  'The payment window could not be loaded, and nothing was charged. Check your connection and try again.';

// Texts of the payment page (S8-09). Only the server's answer picks them.

/** While neither booked nor refunded, by payment status. */
export const pendingText = {
  PENDING: 'We are waiting for the bank to confirm your payment.',
  SUCCEEDED: 'Payment received. Your seats are being booked.',
  REQUIRES_RECONCILIATION: 'We are checking this payment with the bank. This can take a while.',
};

/** Why the money goes back, by refund reason. */
export const refundReasonText = {
  LATE_PAYMENT: 'Your payment arrived after your hold on the seats had ended.',
  DUPLICATE_PAYMENT: 'These seats were already paid for with another payment of yours.',
  SHOW_NOT_SCHEDULED: 'This show is no longer taking place.',
  BOOKING_FAILED: 'Something went wrong on our side while booking your seats.',
  BOOKING_CANCELLED: 'You cancelled this booking. The convenience fee is not refunded.',
  ADMIN_REFUND: 'We cancelled this booking for you.',
  SHOW_CANCELLED: 'The theatre cancelled this show. You get the full amount back, fee included.',
};

/** Followed by the amount, by refund status. */
export const refundStatusText = {
  PENDING: 'Refund initiated:',
  PROCESSING: 'Refund initiated:',
  SUCCEEDED: 'Refunded:',
  FAILED: 'Your refund is delayed; we are working on it:',
  REQUIRES_RECONCILIATION: 'Your refund is delayed; we are working on it:',
};

/** What became of the seats of a failed payment, by the state of their hold. */
export const FailedSeats = Object.freeze({
  HELD: 'Still held for you. You can pay again until the timer ends.',
  BOOKED: 'Booked, with another payment of yours.',
  LOST: 'No longer held. You can pick seats again.',
});
