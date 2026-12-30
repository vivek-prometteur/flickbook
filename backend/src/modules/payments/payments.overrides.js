// What an admin may correct on a payment (S11-06; CLAUDE.md §4.7, spec 12.8.6).
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import * as audit from '../audit/audit.service.js';
import { PaymentEventSource, PaymentStatus } from './payment.model.js';
import * as paymentsRepository from './payments.repository.js';

/**
 * Closes a payment that waits for a person (REQUIRES_RECONCILIATION → CANCELLED), once that person
 * has settled it with Razorpay, e.g. refunded a wrong amount on the Dashboard. That is the only
 * correction: a payment is never marked paid by hand, only Razorpay's own record does that. If
 * Razorpay still reports the right capture later, it is accepted and refunded (S8-04).
 * Any other status → 409 PAYMENT_STATE_CONFLICT. Audited in the same transaction.
 * @param {{ actorUserId: string, paymentId: string, reason: string, requestId?: string }} params
 */
export async function closePaymentAsAdmin({ actorUserId, paymentId, reason, requestId }) {
  await withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        const payment = await paymentsRepository.lockPaymentById(paymentId, transaction);
        if (!payment) {
          throw new AppError({
            code: ErrorCodes.PAYMENT_NOT_FOUND,
            status: 404,
            message: 'Payment not found',
          });
        }
        if (payment.status !== PaymentStatus.REQUIRES_RECONCILIATION) {
          throw new AppError({
            code: ErrorCodes.PAYMENT_STATE_CONFLICT,
            status: 409,
            message: `Payment is ${payment.status}; only one that needs reconciliation can be closed`,
          });
        }
        const change = { fromStatus: payment.status, toStatus: PaymentStatus.CANCELLED };
        await paymentsRepository.updatePayment(paymentId, { status: change.toStatus }, transaction);
        await paymentsRepository.insertPaymentEvent(
          { paymentId, source: PaymentEventSource.ADMIN, eventType: 'admin.closed', ...change },
          transaction,
        );
        await audit.record(
          {
            actor: audit.userActor(actorUserId),
            action: audit.AuditActions.PAYMENT_CLOSED_BY_ADMIN,
            entity: { type: audit.AuditEntities.PAYMENT, id: paymentId },
            before: { status: change.fromStatus },
            after: { status: change.toStatus },
            reason,
            requestId,
          },
          { transaction },
        );
      }),
    {
      label: 'payments:close-as-admin',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    },
  );
}
