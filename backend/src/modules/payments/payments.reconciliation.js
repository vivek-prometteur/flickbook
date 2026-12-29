// Payment reconciliation (S8-06; spec 12.4.7, 12.4.9, 12.4.10, 12.4.16, 12.6.3; CLAUDE.md §4.3,
// §4.7). The backstop when a webhook or a job was lost, or a gateway call had no clear answer.
// Runs in the worker from a Job Scheduler. Two parts:
//
// 1. Payments still CREATED, PENDING or REQUIRES_RECONCILIATION: ask Razorpay and apply its
//    answer through the same rules as verify and the webhook.
//    Claim (one statement, moves next_reconcile_at ahead) → read Razorpay with no transaction
//    open → apply in one short transaction, which looks at the payment again.
// 2. SUCCEEDED payments with neither a booking nor a refund: settled from our own data.
//
// Nothing is guessed: no clear answer from Razorpay changes nothing. The wait between checks of a
// payment doubles each time, but only for checks Razorpay answered: an outage must not leave
// payments waiting for hours after it ends (S8-07).
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import * as reservationsService from '../reservations/reservations.service.js';
import { checkPaymentTransition, PaymentEventSource, PaymentStatus } from './payment.model.js';
import { alertPaymentMismatch } from './payments.alerts.js';
import * as paymentsRepository from './payments.repository.js';
import {
  applyGatewayPayment,
  confirmBookingOfPayment,
  confirmPaidPayment,
  logConfirmation,
} from './payments.service.js';
import * as gateway from './razorpay.gateway.js';

const MAX_WAIT_MS = 6 * 3600 * 1000;

/** What one check did. */
export const ReconcileOutcome = Object.freeze({
  SUCCEEDED: 'SUCCEEDED', // a capture we had missed; now booked or refund pending
  CLOSED: 'CLOSED', // nothing was paid and nothing will be: FAILED or CANCELLED
  UNCHANGED: 'UNCHANGED',
});

/** Money moved (captured), or moved and went back (refunded). */
const isMoney = (payment) => payment.status === 'captured' || payment.status === 'refunded';

/**
 * Razorpay's view of a claimed payment. Without a stored order id (the order call timed out, or
 * we stopped before recording it) the order is looked up by its receipt, our payment id.
 * @returns {Promise<{ orderId: string | null, gatewayPayments: object[] }>} orderId null = no
 *   such order exists at Razorpay
 */
async function readGateway(claimed) {
  const orderId =
    claimed.gatewayOrderId ?? (await gateway.findOrderByReceipt(claimed.id))?.orderId ?? null;
  return { orderId, gatewayPayments: orderId ? await gateway.fetchOrderPayments(orderId) : [] };
}

/** Ends a payment nobody paid: state machine, status and history row. */
async function closePayment({ current, to, eventType }, transaction) {
  checkPaymentTransition(current.status, to);
  const row = await paymentsRepository.updatePayment(current.id, { status: to }, transaction);
  await paymentsRepository.insertPaymentEvent(
    {
      paymentId: current.id,
      source: PaymentEventSource.RECONCILIATION,
      eventType,
      fromStatus: current.status,
      toStatus: to,
    },
    transaction,
  );
  return row;
}

/** Stores an order id found by receipt; a CREATED payment thereby becomes PENDING. */
async function recordFoundOrder({ current, orderId }, transaction) {
  const to = current.status === PaymentStatus.CREATED ? PaymentStatus.PENDING : current.status;
  const row = await paymentsRepository.updatePayment(
    current.id,
    { status: to, gatewayOrderId: orderId },
    transaction,
  );
  await paymentsRepository.insertPaymentEvent(
    {
      paymentId: current.id,
      source: PaymentEventSource.RECONCILIATION,
      eventType: 'reconcile.order_found',
      fromStatus: current.status,
      toStatus: to === current.status ? null : to,
      details: { gatewayOrderId: orderId },
    },
    transaction,
  );
  return row;
}

/**
 * How to end a payment without any money on its order, or null to leave it open.
 * - The order id was never recorded, so the customer never got a checkout: end it now.
 * - PENDING: only when the hold has ended, PAYMENT_CLOSE_AFTER_HOURS have passed (Razorpay may
 *   still settle a slow payment and re-send its webhook before that) and no attempt is
 *   authorized. A capture that still comes later is accepted and refunded (S8-04).
 * - REQUIRES_RECONCILIATION with an order: money was in question; a person decides.
 */
function closingStatus({ row, reservation, neverOffered, gatewayPayments }) {
  if (neverOffered) return PaymentStatus.CANCELLED;
  if (row.status !== PaymentStatus.PENDING) return null;
  if (reservation.status === reservationsService.ReservationStatus.ACTIVE) return null;
  if (Date.now() - row.createdAt.getTime() < env.PAYMENT_CLOSE_AFTER_HOURS * 3600 * 1000) {
    return null;
  }
  if (gatewayPayments.some((payment) => payment.status === 'authorized')) return null;
  return gatewayPayments.some((payment) => payment.status === 'failed')
    ? PaymentStatus.FAILED
    : PaymentStatus.CANCELLED;
}

/**
 * Applies Razorpay's answer in one transaction. Lock order as everywhere: reservation → payment →
 * (when confirming) show → seats. The payment may have moved since it was claimed: every step
 * goes by the locked row.
 */
async function applyAnswer({ claimed, orderId, gatewayPayments }, transaction) {
  await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
  const reservation = await reservationsService.lockReservationForConfirmation(
    claimed.reservationId,
    transaction,
  );
  let row = await paymentsRepository.lockPaymentById(claimed.id, transaction);
  const before = row.status;
  const done = (outcome, extra = {}) => ({
    outcome,
    from: before,
    to: row.status,
    alerts: [],
    booking: null,
    ...extra,
  });
  // The order call was recorded meanwhile (its id, or a refusal): what we read is out of date.
  const orderCallOpen =
    row.status === PaymentStatus.CREATED || row.status === PaymentStatus.REQUIRES_RECONCILIATION;
  if (
    row.gatewayOrderId !== claimed.gatewayOrderId ||
    (row.gatewayOrderId === null && !orderCallOpen)
  ) {
    return done(ReconcileOutcome.UNCHANGED);
  }

  if (!orderId) {
    row = await closePayment(
      { current: row, to: PaymentStatus.FAILED, eventType: 'reconcile.order_not_found' },
      transaction,
    );
    return done(ReconcileOutcome.CLOSED);
  }
  const neverOffered = row.gatewayOrderId === null;
  if (neverOffered) row = await recordFoundOrder({ current: row, orderId }, transaction);

  // The capture that matches our amount first, so it wins over any other on the same order.
  const matches = (payment) =>
    payment.status === 'captured' &&
    payment.amountPaise === row.amountPaise &&
    payment.currency === row.currency;
  const money = gatewayPayments
    .filter(isMoney)
    .sort((a, b) => Number(matches(b)) - Number(matches(a)));
  const alerts = [];
  for (const gatewayPayment of money) {
    const change = await applyGatewayPayment(
      { current: row, gatewayPayment, source: PaymentEventSource.RECONCILIATION },
      transaction,
    );
    row = change.row;
    if (change.mismatchAlert) alerts.push(change.mismatchAlert);
  }

  if (money.length === 0) {
    const to = closingStatus({ row, reservation, neverOffered, gatewayPayments });
    if (!to) return done(ReconcileOutcome.UNCHANGED);
    row = await closePayment({ current: row, to, eventType: 'reconcile.closed' }, transaction);
    return done(ReconcileOutcome.CLOSED);
  }
  const booking = await confirmBookingOfPayment({ payment: row, reservation }, transaction);
  const succeeded = before !== row.status && row.status === PaymentStatus.SUCCEEDED;
  return done(succeeded ? ReconcileOutcome.SUCCEEDED : ReconcileOutcome.UNCHANGED, {
    alerts,
    booking,
  });
}

/**
 * Checks one claimed payment with Razorpay.
 * @param {{ id: string, reservationId: string, gatewayOrderId: string | null }} claimed
 * @returns {Promise<{ outcome: string, from: string, to: string }>}
 * @throws {gateway.GatewayError} no clear answer; nothing was changed
 */
async function reconcilePayment(claimed) {
  const answer = await readGateway(claimed);
  const { alerts, booking, ...result } = await withLockRetry(
    () => sequelize.transaction((transaction) => applyAnswer({ claimed, ...answer }, transaction)),
    {
      label: 'payments:reconcile',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    },
  );
  // After the commit.
  alerts.forEach(alertPaymentMismatch);
  logConfirmation(claimed.id, booking);
  if (result.from !== result.to) {
    logger.info({ paymentId: claimed.id, from: result.from, to: result.to }, 'Payment reconciled');
  }
  return result;
}

/** Part 1. An unclear answer stops the run: Razorpay is down, the others would only wait too. */
async function reconcileWithGateway(counts) {
  for (let i = 0; i < env.PAYMENT_RECONCILE_BATCH_SIZE; i += 1) {
    const claimed = await paymentsRepository.claimPaymentToReconcile({
      afterMs: env.PAYMENT_RECONCILE_AFTER_MS,
      maxWaitMs: MAX_WAIT_MS,
    });
    if (!claimed) return;
    counts.checked += 1;
    try {
      const { outcome } = await reconcilePayment(claimed);
      if (outcome === ReconcileOutcome.SUCCEEDED) counts.succeeded += 1;
      if (outcome === ReconcileOutcome.CLOSED) counts.closed += 1;
    } catch (error) {
      counts.errors += 1;
      const fields = { err: error, paymentId: claimed.id, attempts: claimed.reconcileAttempts };
      if (
        error instanceof gateway.GatewayError &&
        error.kind !== gateway.GatewayErrorKind.REFUSED
      ) {
        await paymentsRepository.scheduleReconciliation(claimed.id, {
          inMs: env.PAYMENT_RECONCILE_AFTER_MS,
        });
        logger.warn(fields, 'Razorpay gave no clear answer; reconciliation continues next run');
        return;
      }
      logger.error(fields, 'Payment could not be reconciled; it will be checked again');
    }
  }
}

/** Part 2. */
async function settleCapturedPayments(counts) {
  const ids = await paymentsRepository.findUnsettledPayments({
    olderThanMs: env.PAYMENT_RECONCILE_AFTER_MS,
    limit: env.PAYMENT_RECONCILE_BATCH_SIZE,
  });
  for (const id of ids) {
    try {
      await confirmPaidPayment(id);
      counts.settled += 1;
    } catch (error) {
      counts.errors += 1;
      logger.error({ err: error, paymentId: id }, 'Captured payment could not be settled');
    }
  }
}

/**
 * One reconciliation run, at most PAYMENT_RECONCILE_BATCH_SIZE payments per part. Safe to repeat
 * and to run in several workers at once. Without Razorpay keys only part 2 runs.
 * @returns {Promise<{ checked: number, succeeded: number, closed: number, settled: number,
 *   errors: number }>}
 */
export async function reconcilePayments() {
  const counts = { checked: 0, succeeded: 0, closed: 0, settled: 0, errors: 0 };
  // First: it needs no gateway, so a Razorpay outage cannot hold it up.
  await settleCapturedPayments(counts);
  if (gateway.isGatewayConfigured()) await reconcileWithGateway(counts);
  return counts;
}
