// Refund worker (S9-03; spec §10.2, 12.4.11, 12.4.12, 12.6.6, 12.6.7; CLAUDE.md §4.3, §4.9). Sends
// the refunds recorded by requestRefund to Razorpay. Runs in the worker from a Job Scheduler.
//
// One refund at a time: claim → call Razorpay with no transaction open → record the answer.
// - Claim: a short transaction makes it PROCESSING, counts the attempt and moves next_attempt_at
//   past the longest possible call. A worker that dies leaves it due again after that.
// - Never sent twice: the receipt is always our refund id, and Razorpay refuses a second refund of
//   a payment with the same receipt. From the second attempt on, Razorpay is first asked whether
//   an earlier call got through after all.
// - Answers: processed → SUCCEEDED; pending → stays PROCESSING with its gateway id (its end is
//   reported later, S9-04); refused (e.g. balance too low) → FAILED and tried again; no clear
//   answer → stays PROCESSING and tried again.
// - A person must look (REQUIRES_RECONCILIATION + alert) when the attempts are used up, when the
//   amount differs, or when Razorpay accepted the refund and then reports it failed: sending a
//   second one by ourselves could pay twice.
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import { TransitionDecision } from '../../shared/utils/stateTransitions.js';
import * as outboxService from '../outbox/outbox.service.js';
import { getGatewayPaymentId } from '../payments/payments.service.js';
import * as gateway from '../payments/razorpay.gateway.js';
import { RefundEventSource, RefundStatus, decideRefundTransition } from './refund.model.js';
import * as refundsRepository from './refunds.repository.js';

const MAX_BACKOFF_MS = 6 * 3600 * 1000;
// A run stops claiming after this long; the next run continues. Keeps worker shutdown quick.
const RUN_BUDGET_MS = 5000;

/** Value of the `alert` field: what log-based alerting matches on (delivery: S12-05). */
export const REFUND_ALERT = 'REFUND_NEEDS_ATTENTION';

/** Two calls (look up, send), each cut off 1 s after RAZORPAY_TIMEOUT_MS, and time to record. */
const leaseMs = () => 2 * (env.RAZORPAY_TIMEOUT_MS + 1000) + 30000;

/** Wait after attempt `attempts` (1, 2, …): base, doubled each time, capped. */
export function refundBackoffMs(attempts) {
  return Math.min(env.REFUND_BACKOFF_MS * 2 ** (attempts - 1), MAX_BACKOFF_MS);
}

function inTransaction(label, work) {
  return withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        return work(transaction);
      }),
    { label, retries: env.DB_LOCK_RETRY_MAX, baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS },
  );
}

/** Takes the refund most overdue, or undefined. `attempts` includes the one now starting. */
function claimRefund() {
  return inTransaction('refunds:claim', async (transaction) => {
    const refund = await refundsRepository.lockRefundToSend(transaction);
    if (!refund) return undefined;
    const decision = decideRefundTransition(refund.status, RefundStatus.PROCESSING);
    if (decision === TransitionDecision.IGNORE) {
      throw new Error(`Refund ${refund.id} is ${refund.status} and cannot be sent`);
    }
    const attempts = refund.attempts + 1;
    await refundsRepository.updateRefund(
      refund.id,
      { status: RefundStatus.PROCESSING, attempts, nextAttemptInMs: leaseMs() },
      transaction,
    );
    if (decision === TransitionDecision.APPLY) {
      await refundsRepository.insertRefundEvent(
        {
          refundId: refund.id,
          source: RefundEventSource.WORKER,
          eventType: 'refund.sending',
          fromStatus: refund.status,
          toStatus: RefundStatus.PROCESSING,
          details: { attempt: attempts },
        },
        transaction,
      );
    }
    return { ...refund, status: RefundStatus.PROCESSING, attempts };
  });
}

/**
 * Asks Razorpay, outside any transaction.
 * @throws {gateway.GatewayError}
 */
async function sendRefund(refund) {
  const gatewayPaymentId = await getGatewayPaymentId(refund.paymentId);
  if (refund.attempts > 1) {
    const earlier = await gateway.findRefundByReceipt(gatewayPaymentId, refund.id);
    if (earlier) return { gatewayPaymentId, gatewayRefund: earlier };
  }
  const gatewayRefund = await gateway.createRefund({
    gatewayPaymentId,
    amountPaise: refund.amountPaise,
    receipt: refund.id,
    notes: { refundId: refund.id, paymentId: refund.paymentId },
  });
  return { gatewayPaymentId, gatewayRefund };
}

/** What Razorpay's refund means for ours. `to` null = accepted, not finished yet. */
function outcomeOf(refund, { gatewayPaymentId, gatewayRefund }) {
  const matches =
    gatewayRefund.paymentId === gatewayPaymentId &&
    gatewayRefund.amountPaise === refund.amountPaise &&
    gatewayRefund.currency === refund.currency;
  if (!matches) {
    return {
      to: RefundStatus.REQUIRES_RECONCILIATION,
      eventType: 'gateway.mismatch',
      details: {
        gatewayPaymentId: gatewayRefund.paymentId,
        amountPaise: gatewayRefund.amountPaise,
        currency: gatewayRefund.currency,
      },
    };
  }
  switch (gatewayRefund.status) {
    case 'processed':
      return { to: RefundStatus.SUCCEEDED, eventType: 'gateway.processed' };
    case 'pending':
      return { to: null, eventType: 'gateway.pending' };
    case 'failed':
      return { to: RefundStatus.REQUIRES_RECONCILIATION, eventType: 'gateway.failed' };
    default:
      return {
        to: RefundStatus.REQUIRES_RECONCILIATION,
        eventType: 'gateway.unknown_status',
        details: { status: String(gatewayRefund.status).slice(0, 50) },
      };
  }
}

/** What an attempt without a refund means: try again later, or give up after the last one. */
function outcomeOfError(refund, error) {
  const refused = error.kind === gateway.GatewayErrorKind.REFUSED;
  const last = refund.attempts >= env.REFUND_MAX_ATTEMPTS;
  const retryAs = refused ? RefundStatus.FAILED : null;
  return {
    to: last ? RefundStatus.REQUIRES_RECONCILIATION : retryAs,
    eventType: refused ? 'gateway.refused' : 'gateway.no_answer',
    details: {
      attempt: refund.attempts,
      httpStatus: error.httpStatus,
      gatewayCode: error.gatewayCode,
      reason: error.reason,
    },
    ofThisAttempt: true,
    nextAttemptInMs: refundBackoffMs(refund.attempts),
  };
}

/**
 * Records an outcome on the locked row. The refund may have moved since it was claimed, so the
 * state machine decides; the failure of an attempt that a newer one has replaced changes nothing.
 * @returns {Promise<string | null>} the new status, null when the status did not change
 */
async function recordOutcome(refund, outcome, gatewayRefundId) {
  const { to, eventType, details, ofThisAttempt = false, nextAttemptInMs } = outcome;
  const applied = await inTransaction('refunds:record', async (transaction) => {
    const current = await refundsRepository.lockRefundById(refund.id, transaction);
    if (ofThisAttempt && current.attempts !== refund.attempts) return null;
    const decision = decideRefundTransition(current.status, to ?? current.status);
    if (decision === TransitionDecision.IGNORE) return null;
    if (decision === TransitionDecision.NOOP && to) return null; // already recorded
    // Without a status change there is news only while it is still being sent.
    if (!to && current.status !== RefundStatus.PROCESSING) return null;
    await refundsRepository.updateRefund(
      refund.id,
      { status: to ?? current.status, gatewayRefundId, nextAttemptInMs },
      transaction,
    );
    await refundsRepository.insertRefundEvent(
      {
        refundId: refund.id,
        source: RefundEventSource.WORKER,
        eventType,
        fromStatus: current.status,
        toStatus: to,
        gatewayRefundId,
        details,
      },
      transaction,
    );
    if (to === RefundStatus.SUCCEEDED) {
      await outboxService.addEvent(
        {
          aggregateType: 'refund',
          aggregateId: refund.id,
          eventType: outboxService.OutboxEventType.REFUND_COMPLETED,
          payload: { refundId: refund.id, paymentId: refund.paymentId },
        },
        transaction,
      );
    }
    return to;
  });

  // After the commit: a rolled back or repeated transaction must not alert.
  const fields = { refundId: refund.id, paymentId: refund.paymentId, eventType, gatewayRefundId };
  if (applied === RefundStatus.REQUIRES_RECONCILIATION) {
    logger.error(
      { alert: REFUND_ALERT, ...fields, attempts: refund.attempts, details },
      'Refund needs a person: it was not completed',
    );
  } else if (applied === RefundStatus.SUCCEEDED) {
    logger.info(fields, 'Refund completed');
  }
  return applied;
}

/** @returns {Promise<{ clear: boolean, status: string | null }>} clear: Razorpay answered */
async function processRefund(refund) {
  // Only after a crash during the last attempt: do not start one more.
  if (refund.attempts > env.REFUND_MAX_ATTEMPTS) {
    const status = await recordOutcome(refund, {
      to: RefundStatus.REQUIRES_RECONCILIATION,
      eventType: 'refund.interrupted',
      details: { attempt: refund.attempts },
      ofThisAttempt: true,
    });
    return { clear: true, status };
  }
  let answer;
  try {
    answer = await sendRefund(refund);
  } catch (error) {
    if (!(error instanceof gateway.GatewayError)) throw error;
    logger.warn(
      { err: error, refundId: refund.id, attempts: refund.attempts },
      'Refund attempt failed',
    );
    const status = await recordOutcome(refund, outcomeOfError(refund, error));
    return { clear: error.kind === gateway.GatewayErrorKind.REFUSED, status };
  }
  const status = await recordOutcome(
    refund,
    outcomeOf(refund, answer),
    answer.gatewayRefund.refundId,
  );
  return { clear: true, status };
}

/**
 * Sends due refunds until none is left or RUN_BUDGET_MS has passed. Safe to repeat and to run in
 * several workers at once. No clear answer ends the run: Razorpay is down and the others, not yet
 * claimed, keep their attempts. Without Razorpay keys nothing is done; refunds stay PENDING.
 * @returns {Promise<{ attempted: number, succeeded: number, escalated: number, errors: number }>}
 */
export async function processDueRefunds() {
  const counts = { attempted: 0, succeeded: 0, escalated: 0, errors: 0 };
  if (!gateway.isGatewayConfigured()) return counts;
  const stopAt = Date.now() + RUN_BUDGET_MS;
  while (Date.now() < stopAt) {
    const refund = await claimRefund();
    if (!refund) break;
    counts.attempted += 1;
    try {
      const { clear, status } = await processRefund(refund);
      if (status === RefundStatus.SUCCEEDED) counts.succeeded += 1;
      if (status === RefundStatus.REQUIRES_RECONCILIATION) counts.escalated += 1;
      if (!clear) break;
    } catch (error) {
      // Our own failure (e.g. the database): the claim runs out and it is looked up and retried.
      counts.errors += 1;
      logger.error({ err: error, refundId: refund.id }, 'Refund could not be processed');
    }
  }
  return counts;
}
