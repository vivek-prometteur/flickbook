// Refund worker (S9-03; spec §10.2, 12.4.11, 12.4.12, 12.6.6, 12.6.7; CLAUDE.md §4.3, §4.9). Sends
// the refunds recorded by requestRefund to Razorpay. Runs in the worker from a Job Scheduler.
//
// One refund at a time: claim → call Razorpay with no transaction open → record the answer.
// - Claim: a short transaction makes it PROCESSING, counts the attempt and moves next_attempt_at
//   past the longest possible call. A worker that dies leaves it due again after that.
// - Never sent twice: the receipt is always our refund id, and Razorpay refuses a second refund of
//   a payment with the same receipt. From the second attempt on, Razorpay is first asked whether
//   an earlier call got through after all.
// - Answers (refunds.outcome.js): processed → SUCCEEDED; pending → stays PROCESSING with its
//   gateway id (a webhook or reconciliation reports its end, S9-04); refused (e.g. balance too low) → FAILED and tried again; no clear
//   answer → stays PROCESSING and tried again.
// - A person must look (REQUIRES_RECONCILIATION + alert) when the attempts are used up, when the
//   amount differs, or when Razorpay accepted the refund and then reports it failed: sending a
//   second one by ourselves could pay twice.
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import { TransitionDecision } from '../../shared/utils/stateTransitions.js';
import { getGatewayPaymentId } from '../payments/payments.service.js';
import * as gateway from '../payments/razorpay.gateway.js';
import { RefundEventSource, RefundStatus, decideRefundTransition } from './refund.model.js';
import {
  announceRefundChange,
  applyRefundOutcome,
  outcomeOfGatewayRefund,
} from './refunds.outcome.js';
import * as refundsRepository from './refunds.repository.js';

const MAX_BACKOFF_MS = 6 * 3600 * 1000;
// A run stops claiming after this long; the next run continues. Keeps worker shutdown quick.
const RUN_BUDGET_MS = 5000;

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
 * @returns {Promise<ReturnType<typeof gateway.mapRefundEntity>>}
 * @throws {gateway.GatewayError}
 */
async function sendRefund(refund) {
  const gatewayPaymentId = await getGatewayPaymentId(refund.paymentId);
  if (refund.attempts > 1) {
    const refunds = await gateway.fetchPaymentRefunds(gatewayPaymentId);
    const earlier = refunds.find(({ receipt }) => receipt === refund.id);
    if (earlier) return earlier;
  }
  return gateway.createRefund({
    gatewayPaymentId,
    amountPaise: refund.amountPaise,
    receipt: refund.id,
    notes: { refundId: refund.id, paymentId: refund.paymentId },
  });
}

/**
 * Records an attempt that gave no refund: tried again later, or handed to a person after the last
 * one. Changes nothing when a newer attempt has replaced this one, or when a webhook has reported
 * meanwhile that an earlier call got through.
 * @param {object} refund as claimed
 * @param {{ eventType: string, retryAs: string, last: boolean, details: object }} failure
 * @returns {Promise<object | null>} the change
 */
async function recordFailure(refund, { eventType, retryAs, last, details }) {
  const to = last ? RefundStatus.REQUIRES_RECONCILIATION : retryAs;
  const change = await inTransaction('refunds:record-failure', async (transaction) => {
    const current = await refundsRepository.lockRefundById(refund.id, transaction);
    if (current.attempts !== refund.attempts || current.gatewayRefundId) return null;
    if (current.status !== RefundStatus.PROCESSING) return null;
    const outcome = { to, eventType, details: { attempt: refund.attempts, ...details } };
    if (to !== current.status) {
      const applied = await applyRefundOutcome(
        current,
        outcome,
        { source: RefundEventSource.WORKER },
        transaction,
      );
      await refundsRepository.scheduleNextAttempt(
        refund.id,
        refundBackoffMs(refund.attempts),
        transaction,
      );
      return applied;
    }
    // No answer: still PROCESSING, only the wait and the history change.
    await refundsRepository.scheduleNextAttempt(
      refund.id,
      refundBackoffMs(refund.attempts),
      transaction,
    );
    await refundsRepository.insertRefundEvent(
      {
        refundId: refund.id,
        source: RefundEventSource.WORKER,
        eventType,
        fromStatus: current.status,
        details: outcome.details,
      },
      transaction,
    );
    return null;
  });
  announceRefundChange(change);
  return change;
}

/** @returns {Promise<{ clear: boolean, status?: string }>} clear: Razorpay answered */
async function processRefund(refund) {
  // Only after a crash during the last attempt: do not start one more.
  if (refund.attempts > env.REFUND_MAX_ATTEMPTS) {
    const change = await recordFailure(refund, { eventType: 'refund.interrupted', last: true });
    return { clear: true, status: change?.to };
  }
  let gatewayRefund;
  try {
    gatewayRefund = await sendRefund(refund);
  } catch (error) {
    if (!(error instanceof gateway.GatewayError)) throw error;
    logger.warn(
      { err: error, refundId: refund.id, attempts: refund.attempts },
      'Refund attempt failed',
    );
    const refused = error.kind === gateway.GatewayErrorKind.REFUSED;
    const change = await recordFailure(refund, {
      eventType: refused ? 'gateway.refused' : 'gateway.no_answer',
      retryAs: refused ? RefundStatus.FAILED : RefundStatus.PROCESSING,
      last: refund.attempts >= env.REFUND_MAX_ATTEMPTS,
      details: {
        httpStatus: error.httpStatus,
        gatewayCode: error.gatewayCode,
        reason: error.reason,
      },
    });
    return { clear: refused, status: change?.to };
  }
  const change = await inTransaction('refunds:record', async (transaction) =>
    applyRefundOutcome(
      await refundsRepository.lockRefundById(refund.id, transaction),
      outcomeOfGatewayRefund(refund, gatewayRefund),
      { source: RefundEventSource.WORKER },
      transaction,
    ),
  );
  announceRefundChange(change);
  return { clear: true, status: change?.to };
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
