import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import { TransitionDecision } from '../../shared/utils/stateTransitions.js';
import * as bookingsService from '../bookings/bookings.service.js';
import * as refundsService from '../refunds/refunds.service.js';
import * as reservationsService from '../reservations/reservations.service.js';
import {
  PaymentEventSource,
  PaymentGateway,
  PaymentStatus,
  decidePaymentTransition,
} from './payment.model.js';
import { outcomeOfGatewayPayment } from './gatewayOutcome.js';
import { raiseAlert } from '../../shared/alerts/alerts.js';
import { alertPaymentMismatch, PaymentAlert } from './payments.alerts.js';
import { scheduleBookingConfirmation } from './bookingConfirmation.js';
import * as paymentsRepository from './payments.repository.js';
import * as gateway from './razorpay.gateway.js';

export {
  PaymentStatus,
  canTransitionPayment,
  checkPaymentTransition,
  decidePaymentTransition,
  isFinalPaymentStatus,
} from './payment.model.js';

const CURRENCY = 'INR'; // D16

const lockRetryOptions = (label) => ({
  label,
  retries: env.DB_LOCK_RETRY_MAX,
  baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
});

function toPayment(row) {
  return {
    id: row.id,
    reservationId: row.reservationId,
    bookingId: row.bookingId,
    status: row.status,
    subtotalPaise: row.subtotalPaise,
    feePaise: row.feePaise,
    taxPaise: row.taxPaise,
    amountPaise: row.amountPaise,
    currency: row.currency,
    gatewayOrderId: row.gatewayOrderId,
    createdAt: row.createdAt.toISOString(),
  };
}

/** What the browser needs to open Razorpay Checkout for a PENDING payment (public data only). */
function toCheckout(row) {
  return {
    gateway: PaymentGateway.RAZORPAY,
    keyId: gateway.publicKeyId(),
    orderId: row.gatewayOrderId,
    amountPaise: row.amountPaise,
    currency: row.currency,
  };
}

function gatewayUnavailable(cause) {
  return new AppError({
    code: ErrorCodes.PAYMENT_GATEWAY_UNAVAILABLE,
    status: 503,
    message: 'Payments are unavailable right now; please try again shortly',
    retryAfterSeconds: 5,
    cause,
  });
}

/**
 * Starts paying for the caller's reservation (S7-03; spec §9.1–9.2, CLAUDE.md §4.3–4.4, §4.7).
 * Idempotent per reservation: while a payment of it is open, that payment is returned.
 * 1. One short transaction: lock the reservation (owner only, else 404); it must be ACTIVE and
 *    not past expires_at (409 RESERVATION_NOT_ACTIVE); an open payment → returned if PENDING,
 *    409 PAYMENT_IN_PROGRESS if still CREATED (another request is creating its order);
 *    D6: less than PAYMENT_MIN_HOLD_SECONDS left → 409 RESERVATION_EXPIRING_SOON; amounts from
 *    the seat price snapshots + D9 fee per ticket (never from the client); insert CREATED.
 * 2. No transaction: create the Razorpay order (receipt = our payment id, notes = ids only).
 * 3. One short transaction recording the outcome (see recordOrderOutcome).
 * @param {{ userId: string, reservationId: string }} params
 * @returns {Promise<{ created: boolean, payment: object, checkout: object }>}
 */
export async function createPaymentOrder({ userId, reservationId }) {
  if (!gateway.isGatewayConfigured()) throw gatewayUnavailable();

  const opened = await withLockRetry(
    () => openPayment({ userId, reservationId }),
    lockRetryOptions('payments:open'),
  );
  if (!opened.created) {
    return { created: false, payment: toPayment(opened.row), checkout: toCheckout(opened.row) };
  }

  const payment = opened.row;
  let order;
  try {
    order = await gateway.createOrder({
      amountPaise: payment.amountPaise,
      currency: payment.currency,
      receipt: payment.id,
      notes: { paymentId: payment.id, reservationId: payment.reservationId },
    });
  } catch (error) {
    if (!(error instanceof gateway.GatewayError)) throw error;
    return failOrder(payment, error);
  }

  if (order.amountPaise !== payment.amountPaise || order.currency !== payment.currency) {
    // The gateway's order does not match what we asked for: never let it be paid as is.
    await recordOrderOutcome(payment.id, {
      to: PaymentStatus.REQUIRES_RECONCILIATION,
      gatewayOrderId: order.orderId,
      eventType: 'order.amount_mismatch',
      amountPaise: order.amountPaise,
      currency: order.currency,
    });
    alertPaymentMismatch({
      paymentId: payment.id,
      source: PaymentEventSource.API,
      eventType: 'order.amount_mismatch',
      status: PaymentStatus.REQUIRES_RECONCILIATION,
      expected: {
        orderId: order.orderId,
        amountPaise: payment.amountPaise,
        currency: payment.currency,
      },
      received: {
        orderId: order.orderId,
        amountPaise: order.amountPaise,
        currency: order.currency,
      },
    });
    throw new AppError({
      code: ErrorCodes.PAYMENT_GATEWAY_ERROR,
      status: 502,
      message: 'The payment could not be started; please try again',
    });
  }

  const { row, applied } = await recordOrderOutcome(payment.id, {
    to: PaymentStatus.PENDING,
    gatewayOrderId: order.orderId,
    eventType: 'order.created',
    amountPaise: order.amountPaise,
    currency: order.currency,
  });
  if (!applied) {
    // Ended meanwhile (e.g. cancelled with its reservation). The order id is kept, so a late
    // capture can still be matched and refunded (Sprint 8).
    throw new AppError({
      code: ErrorCodes.RESERVATION_NOT_ACTIVE,
      status: 409,
      message: 'This reservation is no longer active',
    });
  }
  return { created: true, payment: toPayment(row), checkout: toCheckout(row) };
}

/**
 * The caller's payment as stored, with what became of it (S7-04, S8-09: the payment page polls
 * it): `bookingId` once it is booked, `refund` once it is being refunded (both after that booking
 * was cancelled, S9-02). SUCCEEDED with neither means the confirmation is still running. Another
 * user's payment or an unknown id → 404 PAYMENT_NOT_FOUND. Nothing is written; success is only
 * what the server recorded from a verified gateway confirmation (S7-05/S7-06).
 * @param {{ userId: string, paymentId: string }} params
 */
export async function getPayment({ userId, paymentId }) {
  const row = await paymentsRepository.findPaymentOfUser(paymentId, userId);
  if (!row) {
    throw new AppError({
      code: ErrorCodes.PAYMENT_NOT_FOUND,
      status: 404,
      message: 'Payment not found',
    });
  }
  return { ...toPayment(row), refund: await refundsService.getRefundOfPayment(row.id) };
}

/**
 * The browser's report after Razorpay Checkout (S7-05; spec §9.1, CLAUDE.md §4.3, §4.7).
 * Only a hint: this request never creates a booking and never touches the reservation. Steps:
 * 1. The payment must be the caller's (else 404 PAYMENT_NOT_FOUND, like GET).
 * 2. Signature: HMAC-SHA256(`<our stored order id>|<razorpayPaymentId>`) compared in constant
 *    time; the order id the browser sent must equal ours. Any mismatch → 400
 *    PAYMENT_SIGNATURE_INVALID, nothing written, signature never logged.
 * 3. Already SUCCEEDED → returned as is (no gateway call).
 * 4. No transaction: fetch the payment from Razorpay (the signature proves only that Razorpay
 *    issued the id). Timeout / 5xx → 503 PAYMENT_GATEWAY_UNAVAILABLE, refusal → 502, and in both
 *    cases the status stays and the next reconciliation run checks the payment (S8-07): the
 *    customer has probably paid, and only a check before the hold ends can still book the seats.
 * 5. One short transaction: lock the payment, applyGatewayPayment (source VERIFY).
 * 6. After commit, SUCCEEDED without a booking → a worker job confirms it from the stored payment
 *    (S8-02, confirmPaidPayment). The capture webhook does the same on its own, whichever is first.
 * @param {{ userId: string, paymentId: string, razorpayOrderId: string,
 *   razorpayPaymentId: string, razorpaySignature: string }} params
 * @returns {Promise<object>} the payment as stored afterwards
 */
export async function verifyPayment({
  userId,
  paymentId,
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
}) {
  if (!gateway.isGatewayConfigured()) throw gatewayUnavailable();

  const payment = await paymentsRepository.findPaymentOfUser(paymentId, userId);
  if (!payment) {
    throw new AppError({
      code: ErrorCodes.PAYMENT_NOT_FOUND,
      status: 404,
      message: 'Payment not found',
    });
  }

  const signatureValid =
    payment.gatewayOrderId !== null &&
    razorpayOrderId === payment.gatewayOrderId &&
    gateway.verifyCheckoutSignature({
      orderId: payment.gatewayOrderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
    });
  if (!signatureValid) {
    logger.warn({ paymentId }, 'Payment verification with an invalid signature');
    throw new AppError({
      code: ErrorCodes.PAYMENT_SIGNATURE_INVALID,
      status: 400,
      message: 'The payment confirmation could not be verified',
    });
  }

  if (payment.status === PaymentStatus.SUCCEEDED) {
    if (!payment.bookingId) await scheduleBookingConfirmation(payment.id);
    return toPayment(payment);
  }

  let gatewayPayment;
  try {
    gatewayPayment = await gateway.fetchPayment(razorpayPaymentId);
  } catch (error) {
    if (!(error instanceof gateway.GatewayError)) throw error;
    logger.warn(
      { paymentId, kind: error.kind, httpStatus: error.httpStatus, gatewayCode: error.gatewayCode },
      'Razorpay payment fetch failed during verification; reconciliation will check it',
    );
    await paymentsRepository.scheduleReconciliation(paymentId, { inMs: 0, restart: true });
    if (error.kind === gateway.GatewayErrorKind.REFUSED) {
      throw new AppError({
        code: ErrorCodes.PAYMENT_GATEWAY_ERROR,
        status: 502,
        message: 'The payment could not be checked with the gateway',
        cause: error,
      });
    }
    throw gatewayUnavailable(error);
  }

  // Step 5: one short transaction.
  const { row, mismatchAlert } = await withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        const current = await paymentsRepository.lockPaymentById(paymentId, transaction);
        return applyGatewayPayment(
          { current, gatewayPayment, source: PaymentEventSource.VERIFY },
          transaction,
        );
      }),
    lockRetryOptions('payments:record-verify'),
  );
  if (mismatchAlert) alertPaymentMismatch(mismatchAlert);
  if (row.status === PaymentStatus.SUCCEEDED && !row.bookingId) {
    await scheduleBookingConfirmation(row.id);
  }
  return toPayment(row);
}

const { ConfirmOutcome } = bookingsService;
const { RefundReason } = refundsService;

/** Why a captured payment that cannot become a booking is refunded (S8-04). */
const REFUND_REASONS = Object.freeze({
  [ConfirmOutcome.RESERVATION_ENDED]: RefundReason.LATE_PAYMENT,
  [ConfirmOutcome.ALREADY_BOOKED]: RefundReason.DUPLICATE_PAYMENT,
  [ConfirmOutcome.SHOW_NOT_SCHEDULED]: RefundReason.SHOW_NOT_SCHEDULED,
  [ConfirmOutcome.SEATS_NOT_HELD]: RefundReason.BOOKING_FAILED,
  [ConfirmOutcome.AMOUNT_MISMATCH]: RefundReason.BOOKING_FAILED,
});

/**
 * Settles a captured payment in the caller's transaction, which has locked the reservation row
 * and then the payment row: it either confirms the booking it paid for (S8-02) or, when that is
 * no longer possible, gets a PENDING refund in full (S8-04; D5, R7) and stays SUCCEEDED without a
 * booking. A late payment never takes seats back, even if they are still free.
 * Idempotent: nothing to do unless the payment is SUCCEEDED with neither a booking nor a refund,
 * so a payment is never both booked and refunded.
 * @param {{ payment: object, reservation: object }} params
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ outcome: string, bookingId?: string, reference?: string,
 *   refundId?: string } | null>}
 */
export async function confirmBookingOfPayment({ payment, reservation }, transaction) {
  if (payment.status !== PaymentStatus.SUCCEEDED || payment.bookingId) return null;
  if (await refundsService.hasRefund(payment.id, transaction)) return null;
  const result = await bookingsService.confirmBooking({ reservation, payment }, transaction);
  if (result.outcome === ConfirmOutcome.CONFIRMED) {
    await paymentsRepository.linkBooking(payment.id, result.bookingId, transaction);
    return result;
  }
  const refund = await refundsService.requestFullRefund(
    { payment, reason: REFUND_REASONS[result.outcome] },
    transaction,
  );
  return { ...result, refundId: refund.id };
}

/**
 * Logs what a confirmation did. Call it after the commit. Late and duplicate payments are normal
 * (warn); BOOKING_FAILED means our own data is inconsistent (error).
 */
export function logConfirmation(paymentId, confirmation) {
  if (!confirmation) return;
  const { outcome, bookingId, refundId } = confirmation;
  if (outcome === ConfirmOutcome.CONFIRMED) {
    logger.info({ paymentId, bookingId }, 'Booking confirmed');
    return;
  }
  const level = REFUND_REASONS[outcome] === RefundReason.BOOKING_FAILED ? 'error' : 'warn';
  logger[level](
    { paymentId, outcome, refundId },
    'Payment captured but its booking cannot be confirmed; refund pending',
  );
}

/**
 * Confirms the booking of a stored SUCCEEDED payment (worker job scheduled by verifyPayment), in
 * one short transaction with lock timeout and retries: reservation row → payment row →
 * confirmBookingOfPayment. Decides from the database only, so running it again, late or at the
 * same time as the webhook is harmless.
 * @param {string} paymentId
 * @returns {Promise<{ outcome: string, bookingId?: string, reference?: string,
 *   refundId?: string }>}
 */
export async function confirmPaidPayment(paymentId) {
  const confirmation = await withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        const ids = await paymentsRepository.findPaymentIds({ paymentId }, transaction);
        if (!ids) return null;
        const reservation = await reservationsService.lockReservationForConfirmation(
          ids.reservationId,
          transaction,
        );
        const payment = await paymentsRepository.lockPaymentById(ids.id, transaction);
        return confirmBookingOfPayment({ payment, reservation }, transaction);
      }),
    lockRetryOptions('payments:confirm-booking'),
  );
  logConfirmation(paymentId, confirmation);
  return confirmation ?? { outcome: 'NOTHING_TO_DO' };
}

/**
 * For a cancellation (S9-02): locks the payment that paid for a booking, in the caller's
 * transaction, so its refund can be requested. Every booking has one; without it, an error.
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, reservationId: string, amountPaise: number, currency: string }>}
 */
export async function lockPaymentOfBooking(bookingId, transaction) {
  const payment = await paymentsRepository.lockPaymentByBooking(bookingId, transaction);
  if (!payment) throw new Error(`Booking ${bookingId} has no payment`);
  return payment;
}

/**
 * The payment that paid for a booking (S9-06). Every booking has one; without it, an error.
 * @param {string} bookingId
 * @returns {Promise<string>}
 */
export async function getPaymentIdOfBooking(bookingId) {
  const paymentId = await paymentsRepository.findIdByBooking(bookingId);
  if (!paymentId) throw new Error(`Booking ${bookingId} has no payment`);
  return paymentId;
}

/**
 * For a notification (S10-04): who paid, for which show, and the booking if it became one.
 * @param {string} paymentId
 * @returns {Promise<{ userId: string, showId: string, bookingId: string | null }>}
 */
export async function getPaymentContext(paymentId) {
  const context = await paymentsRepository.findPaymentContext(paymentId);
  if (!context) throw new Error(`Unknown payment ${paymentId}`);
  return context;
}

/**
 * Razorpay's id of a captured payment, for sending its refund (S9-03).
 * @param {string} paymentId
 * @returns {Promise<string>}
 */
export async function getGatewayPaymentId(paymentId) {
  const gatewayPaymentId = await paymentsRepository.findGatewayPaymentId(paymentId);
  if (!gatewayPaymentId) throw new Error(`Payment ${paymentId} was never captured`);
  return gatewayPaymentId;
}

/** Event type prefix by who read Razorpay's record. */
const EVENT_PREFIX = Object.freeze({
  [PaymentEventSource.WEBHOOK]: 'webhook',
  [PaymentEventSource.VERIFY]: 'verify',
  [PaymentEventSource.RECONCILIATION]: 'reconcile',
});

/**
 * Applies Razorpay's record of a payment to our payment row, which the caller has locked
 * FOR UPDATE in `transaction` (S7-05 verify, S7-06 webhook, S8-06 reconciliation): outcome rules in gatewayOutcome.js,
 * the change through the state machine (stale, duplicate or backwards → unchanged), the gateway
 * payment id stored on SUCCEEDED, and one history row (with the webhook row when given; the
 * database allows one per webhook and payment).
 *
 * Amount/currency/order guard (S7-07): a mismatch never becomes SUCCEEDED. It is returned as
 * `mismatchAlert`, which the caller passes to alertPaymentMismatch AFTER its commit (a rollback
 * or lock retry must not alert); only the first report of that mismatch for that Razorpay
 * payment has one, so verify, order.paid and payment.captured together alert once.
 * A failed attempt never moves REQUIRES_RECONCILIATION to FAILED here: one attempt says nothing
 * about the money already in question.
 * Reconciliation reads the same record again and again: it writes a history row only for news.
 * @param {{ current: object, gatewayPayment: { paymentId: string, orderId: string | null,
 *   status: string, amountPaise: number, currency: string }, source: string,
 *   webhookEventId?: string }} params
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ row: object, applied: boolean, eventType: string,
 *   mismatchAlert: object | null }>}
 */
export async function applyGatewayPayment(
  { current, gatewayPayment, source, webhookEventId },
  transaction,
) {
  const prefix = EVENT_PREFIX[source];
  const { to, eventType, mismatch } = outcomeOfGatewayPayment(current, gatewayPayment, prefix);
  // Read before this report's own history row is written; the payment row lock serializes reports.
  const firstMismatch =
    mismatch &&
    !(await paymentsRepository.hasMismatchEvent(
      { paymentId: current.id, gatewayPaymentId: gatewayPayment.paymentId, eventType },
      transaction,
    ));
  let decision = to ? decidePaymentTransition(current.status, to) : null;
  if (current.status === PaymentStatus.REQUIRES_RECONCILIATION && to === PaymentStatus.FAILED) {
    decision = TransitionDecision.IGNORE;
  }
  const applied = decision === TransitionDecision.APPLY;
  if (
    to === PaymentStatus.SUCCEEDED &&
    current.status === PaymentStatus.SUCCEEDED &&
    current.gatewayPaymentId !== gatewayPayment.paymentId
  ) {
    // Two captures on one order: money moved twice. We refund one payment per order (S8-04), so
    // a person must refund this one.
    raiseAlert(
      logger,
      PaymentAlert.DOUBLE_CAPTURE,
      { paymentId: current.id, gatewayPaymentId: gatewayPayment.paymentId },
      'Second captured Razorpay payment on one order',
    );
  }
  const row = applied
    ? await paymentsRepository.updatePayment(
        current.id,
        {
          status: to,
          gatewayPaymentId: to === PaymentStatus.SUCCEEDED ? gatewayPayment.paymentId : undefined,
        },
        transaction,
      )
    : current;
  const news = source !== PaymentEventSource.RECONCILIATION || applied || firstMismatch;
  if (news)
    await paymentsRepository.insertPaymentEvent(
      {
        paymentId: current.id,
        webhookEventId,
        source,
        eventType,
        fromStatus: current.status,
        toStatus: applied ? to : null,
        gatewayPaymentId: gatewayPayment.paymentId,
        amountPaise: gatewayPayment.amountPaise,
        currency: gatewayPayment.currency,
        details: {
          gatewayStatus: gatewayPayment.status,
          gatewayOrderId: gatewayPayment.orderId,
          decision: decision ?? 'NONE',
        },
      },
      transaction,
    );
  const mismatchAlert = firstMismatch
    ? {
        paymentId: current.id,
        source,
        eventType,
        status: row.status,
        gatewayPaymentId: gatewayPayment.paymentId,
        expected: {
          orderId: current.gatewayOrderId,
          amountPaise: current.amountPaise,
          currency: current.currency,
        },
        received: {
          orderId: gatewayPayment.orderId,
          amountPaise: gatewayPayment.amountPaise,
          currency: gatewayPayment.currency,
        },
      }
    : null;
  return { row, applied, eventType, mismatchAlert };
}

/** Step 1 of createPaymentOrder: a single transaction. */
function openPayment({ userId, reservationId }) {
  return sequelize.transaction(async (transaction) => {
    await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
    const reservation = await reservationsService.lockReservationForPayment(
      { userId, reservationId },
      transaction,
    );
    if (reservation.status !== reservationsService.ReservationStatus.ACTIVE) {
      throw new AppError({
        code: ErrorCodes.RESERVATION_NOT_ACTIVE,
        status: 409,
        message: 'This reservation is no longer active',
        details: { status: reservation.status },
      });
    }

    const open = await paymentsRepository.findOpenPaymentOfReservation(reservation.id, transaction);
    if (open?.status === PaymentStatus.PENDING) return { created: false, row: open };
    if (open) {
      throw new AppError({
        code: ErrorCodes.PAYMENT_IN_PROGRESS,
        status: 409,
        message: 'A payment for this reservation is being started; please wait',
        retryAfterSeconds: 2,
        details: { paymentId: open.id },
      });
    }

    if (reservation.msUntilExpiry < env.PAYMENT_MIN_HOLD_SECONDS * 1000) {
      throw new AppError({
        code: ErrorCodes.RESERVATION_EXPIRING_SOON,
        status: 409,
        message: 'This hold is about to expire; pick your seats again to pay',
        details: { msUntilExpiry: reservation.msUntilExpiry },
      });
    }

    const subtotalPaise = reservation.subtotalPaise;
    const feePaise = reservation.seatCount * env.CONVENIENCE_FEE_PAISE_PER_TICKET;
    const taxPaise = 0; // GST deferred (D9)
    const row = await paymentsRepository.insertPayment(
      {
        reservationId: reservation.id,
        subtotalPaise,
        feePaise,
        taxPaise,
        amountPaise: subtotalPaise + feePaise + taxPaise,
        currency: CURRENCY,
      },
      transaction,
    );
    await paymentsRepository.insertPaymentEvent(
      {
        paymentId: row.id,
        source: PaymentEventSource.API,
        eventType: 'payment.created',
        toStatus: PaymentStatus.CREATED,
        amountPaise: row.amountPaise,
        currency: row.currency,
      },
      transaction,
    );
    return { created: true, row };
  });
}

/**
 * Step 3: records what the gateway call produced, in one short transaction: lock the payment,
 * apply the transition if the state machine allows it from the current status (it may have
 * moved meanwhile), always store the order id when there is one, and append a history row.
 * @returns {Promise<{ row: object, applied: boolean }>}
 */
function recordOrderOutcome(
  paymentId,
  { to, gatewayOrderId, eventType, amountPaise, currency, details },
) {
  return withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        const current = await paymentsRepository.lockPaymentById(paymentId, transaction);
        const applied = decidePaymentTransition(current.status, to) === TransitionDecision.APPLY;
        const row = await paymentsRepository.updatePayment(
          paymentId,
          { status: applied ? to : current.status, gatewayOrderId },
          transaction,
        );
        await paymentsRepository.insertPaymentEvent(
          {
            paymentId,
            source: PaymentEventSource.API,
            eventType,
            fromStatus: current.status,
            toStatus: applied ? to : null,
            amountPaise,
            currency,
            details: gatewayOrderId ? { ...details, gatewayOrderId } : details,
          },
          transaction,
        );
        return { row, applied };
      }),
    lockRetryOptions('payments:record-order'),
  );
}

/**
 * The order call failed. A definite refusal → FAILED (502); anything unclear → never FAILED
 * (CLAUDE.md §4.7): REQUIRES_RECONCILIATION (503), because PENDING needs an order id. That status
 * is what schedules the check: the reconciliation job looks the order up by its receipt (S8-06).
 * The customer may try again, which opens a new attempt (such a payment is not "open").
 */
async function failOrder(payment, error) {
  const refused = error.kind === gateway.GatewayErrorKind.REFUSED;
  await recordOrderOutcome(payment.id, {
    to: refused ? PaymentStatus.FAILED : PaymentStatus.REQUIRES_RECONCILIATION,
    eventType: refused ? 'order.refused' : 'order.unknown',
    details: {
      httpStatus: error.httpStatus,
      gatewayCode: error.gatewayCode,
      reason: error.reason,
    },
  });
  logger.warn(
    {
      paymentId: payment.id,
      kind: error.kind,
      httpStatus: error.httpStatus,
      gatewayCode: error.gatewayCode,
    },
    'Razorpay order creation failed',
  );
  if (refused) {
    throw new AppError({
      code: ErrorCodes.PAYMENT_GATEWAY_ERROR,
      status: 502,
      message: 'The payment could not be started; please try again',
      cause: error,
    });
  }
  throw gatewayUnavailable(error);
}
