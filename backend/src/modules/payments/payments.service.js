import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import * as reservationsService from '../reservations/reservations.service.js';
import {
  PaymentEventSource,
  PaymentGateway,
  PaymentStatus,
  TransitionDecision,
  decidePaymentTransition,
} from './payment.model.js';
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
    logger.error({ paymentId: payment.id }, 'Razorpay order amount/currency mismatch');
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
 * The caller's payment as stored (S7-04: the checkout page polls it). Another user's payment
 * or an unknown id → 404 PAYMENT_NOT_FOUND. Nothing is written; success is only what the server
 * recorded from a verified gateway confirmation (S7-05/S7-06).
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
  return toPayment(row);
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
 * (CLAUDE.md §4.7): REQUIRES_RECONCILIATION (503); the customer may try again, which opens a new
 * attempt (a REQUIRES_RECONCILIATION payment is not "open").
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
