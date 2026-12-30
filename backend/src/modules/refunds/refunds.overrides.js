// What an admin may do with a refund that is stuck (S11-06; spec 12.8.6).
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import * as audit from '../audit/audit.service.js';
import { RefundEventSource, RefundStatus } from './refund.model.js';
import * as refundsRepository from './refunds.repository.js';

const RETRYABLE = [RefundStatus.REQUIRES_RECONCILIATION, RefundStatus.FAILED];

/**
 * Sends a stuck refund again (the worker does, within seconds), with a fresh set of attempts, e.g.
 * after the Razorpay balance was topped up. The same row and receipt, so it cannot be paid twice.
 * Only while Razorpay has never accepted it: one that was accepted and then failed is refunded by
 * hand on the Dashboard, which reconciliation notices (S9-04) → 409 REFUND_NOT_RETRYABLE.
 * Audited in the same transaction.
 * @param {{ actorUserId: string, refundId: string, reason: string, requestId?: string }} params
 */
export async function retryRefundAsAdmin({ actorUserId, refundId, reason, requestId }) {
  await withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        const refund = await refundsRepository.lockRefundById(refundId, transaction);
        if (!refund) {
          throw new AppError({
            code: ErrorCodes.REFUND_NOT_FOUND,
            status: 404,
            message: 'Refund not found',
          });
        }
        if (!RETRYABLE.includes(refund.status) || refund.gatewayRefundId) {
          throw new AppError({
            code: ErrorCodes.REFUND_NOT_RETRYABLE,
            status: 409,
            message: 'This refund cannot be sent again',
          });
        }
        const change = { fromStatus: refund.status, toStatus: RefundStatus.PROCESSING };
        await refundsRepository.updateRefund(
          refundId,
          // Not 0: from the second attempt on the worker first asks Razorpay whether an earlier
          // call got through.
          { status: change.toStatus, attempts: 1, nextAttemptInMs: 0 },
          transaction,
        );
        await refundsRepository.insertRefundEvent(
          {
            refundId,
            source: RefundEventSource.ADMIN,
            eventType: 'admin.retried',
            details: { attemptsBefore: refund.attempts },
            ...change,
          },
          transaction,
        );
        await audit.record(
          {
            actor: audit.userActor(actorUserId),
            action: audit.AuditActions.REFUND_RETRIED_BY_ADMIN,
            entity: { type: audit.AuditEntities.REFUND, id: refundId },
            before: { status: change.fromStatus },
            after: { status: change.toStatus },
            reason,
            requestId,
          },
          { transaction },
        );
      }),
    {
      label: 'refunds:retry-as-admin',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    },
  );
}
