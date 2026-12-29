// Refund reconciliation (S9-04; spec §10.3, 12.4.16, 12.6.4; CLAUDE.md §4.3). The backstop when a
// refund webhook was lost or never came. Runs in the worker from a Job Scheduler and asks Razorpay
// about refunds that are:
// - PROCESSING and accepted by Razorpay (it has given an id): have they finished?
// - REQUIRES_RECONCILIATION: did one go through after all, or has a person refunded it by hand?
// Refunds not accepted yet belong to the refund worker (S9-03), which asks before sending again.
//
// Claim (one statement, moves next_reconcile_at ahead) → read Razorpay with no transaction open →
// apply in one short transaction. The wait doubles per answered check, at most 6 hours; an outage
// does not lengthen it (S8-07). Never sends money.
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import { getGatewayPaymentId } from '../payments/payments.service.js';
import * as gateway from '../payments/razorpay.gateway.js';
import { RefundStatus } from './refund.model.js';
import { announceRefundChange, applyRefundReport, isOurRefund } from './refunds.outcome.js';
import * as refundsRepository from './refunds.repository.js';

const MAX_WAIT_MS = 6 * 3600 * 1000;
const BATCH_SIZE = 50;

/** Ours among the payment's refunds; a processed one first (another may have failed before it). */
function pickOurs(refund, gatewayRefunds) {
  const ours = gatewayRefunds.filter((gatewayRefund) => isOurRefund(refund, gatewayRefund));
  return ours.find((gatewayRefund) => gatewayRefund.status === 'processed') ?? ours[0];
}

/** @throws {gateway.GatewayError} no clear answer; nothing was changed */
async function reconcileRefund(refund) {
  const gatewayRefunds = await gateway.fetchPaymentRefunds(
    await getGatewayPaymentId(refund.paymentId),
  );
  const gatewayRefund = pickOurs(refund, gatewayRefunds);
  if (!gatewayRefund) {
    if (refund.gatewayRefundId) {
      logger.warn(
        { refundId: refund.id, gatewayRefundId: refund.gatewayRefundId },
        'Razorpay does not list a refund it had accepted; it will be checked again',
      );
    }
    return null;
  }
  const { change } = await withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        return applyRefundReport({ paymentId: refund.paymentId, gatewayRefund }, transaction);
      }),
    {
      label: 'refunds:reconcile',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    },
  );
  announceRefundChange(change);
  return change;
}

/**
 * One run, at most 50 refunds. Safe to repeat and to run in several workers at once. An unclear
 * answer ends the run: Razorpay is down. Without Razorpay keys nothing is done.
 * @returns {Promise<{ checked: number, succeeded: number, escalated: number, errors: number }>}
 */
export async function reconcileRefunds() {
  const counts = { checked: 0, succeeded: 0, escalated: 0, errors: 0 };
  if (!gateway.isGatewayConfigured()) return counts;
  while (counts.checked < BATCH_SIZE) {
    const refund = await refundsRepository.claimRefundToReconcile({
      afterMs: env.REFUND_RECONCILE_AFTER_MS,
      maxWaitMs: MAX_WAIT_MS,
    });
    if (!refund) break;
    counts.checked += 1;
    try {
      const change = await reconcileRefund(refund);
      if (change?.to === RefundStatus.SUCCEEDED) counts.succeeded += 1;
      if (change?.to === RefundStatus.REQUIRES_RECONCILIATION) counts.escalated += 1;
    } catch (error) {
      counts.errors += 1;
      const fields = { err: error, refundId: refund.id };
      if (
        error instanceof gateway.GatewayError &&
        error.kind !== gateway.GatewayErrorKind.REFUSED
      ) {
        await refundsRepository.takeBackReconcileAttempt(refund.id, {
          inMs: env.REFUND_RECONCILE_AFTER_MS,
        });
        logger.warn(fields, 'Razorpay gave no clear answer; refund checks continue next run');
        break;
      }
      logger.error(fields, 'Refund could not be checked; it will be checked again');
    }
  }
  return counts;
}
