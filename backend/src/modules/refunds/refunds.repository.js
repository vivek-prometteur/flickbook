import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

/**
 * Inserts a PENDING refund. A second one for the same payment is refused by the database
 * (refunds_payment_uq).
 * @param {{ paymentId: string, amountPaise: number, currency: string, reason: string }} values
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string }>}
 */
export async function insertRefund(values, transaction) {
  const [row] = await sequelize.query(
    `INSERT INTO refunds (payment_id, amount_paise, currency, reason)
     VALUES (:paymentId, :amountPaise, :currency, :reason)
     RETURNING id`,
    { replacements: values, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * True when the payment has a refund, in any state.
 * @param {string} paymentId
 * @param {import('sequelize').Transaction} transaction
 */
export async function existsForPayment(paymentId, transaction) {
  const [row] = await sequelize.query(
    `SELECT EXISTS (SELECT 1 FROM refunds WHERE payment_id = :paymentId) AS "found"`,
    { replacements: { paymentId }, type: QueryTypes.SELECT, transaction },
  );
  return row.found;
}

/**
 * The payment's refund, if any (at most one, refunds_payment_uq).
 * @param {string} paymentId
 * @returns {Promise<{ status: string, reason: string, amountPaise: number } | undefined>}
 */
export async function findByPayment(paymentId) {
  const [row] = await sequelize.query(
    `SELECT status, reason, amount_paise AS "amountPaise" FROM refunds
     WHERE payment_id = :paymentId`,
    { replacements: { paymentId }, type: QueryTypes.SELECT },
  );
  return row;
}

const REFUND_COLUMNS = `
  id, payment_id AS "paymentId", amount_paise AS "amountPaise", currency, status,
  gateway_refund_id AS "gatewayRefundId", attempts
`;

/**
 * Locks the refund most overdue to be sent to the gateway (S9-03): not accepted there yet and
 * past its next_attempt_at. A row another worker has locked is skipped. Uses refunds_to_send_idx.
 * @param {import('sequelize').Transaction} transaction
 */
export async function lockRefundToSend(transaction) {
  const [row] = await sequelize.query(
    `SELECT ${REFUND_COLUMNS} FROM refunds
     WHERE status IN ('PENDING', 'PROCESSING', 'FAILED') AND gateway_refund_id IS NULL
       AND next_attempt_at <= now()
     ORDER BY next_attempt_at
     LIMIT 1
     FOR UPDATE SKIP LOCKED`,
    { type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Locks a refund row FOR UPDATE.
 * @param {string} refundId
 * @param {import('sequelize').Transaction} transaction
 */
export async function lockRefundById(refundId, transaction) {
  const [row] = await sequelize.query(
    `SELECT ${REFUND_COLUMNS} FROM refunds WHERE id = :refundId FOR UPDATE`,
    { replacements: { refundId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Writes a locked refund's status and, when given, its gateway id, attempt count and the wait
 * until the next attempt. The caller has checked the transition.
 * @param {string} refundId
 * @param {{ status: string, gatewayRefundId?: string, attempts?: number,
 *   nextAttemptInMs?: number }} changes
 * @param {import('sequelize').Transaction} transaction
 */
export async function updateRefund(
  refundId,
  { status, gatewayRefundId, attempts, nextAttemptInMs },
  transaction,
) {
  await sequelize.query(
    `UPDATE refunds
     SET status = :status,
         gateway_refund_id = COALESCE(:gatewayRefundId, gateway_refund_id),
         attempts = COALESCE(:attempts, attempts),
         next_attempt_at = COALESCE(now() + make_interval(secs => :waitSeconds), next_attempt_at),
         updated_at = now()
     WHERE id = :refundId`,
    {
      replacements: {
        refundId,
        status,
        gatewayRefundId: gatewayRefundId ?? null,
        attempts: attempts ?? null,
        waitSeconds: nextAttemptInMs === undefined ? null : nextAttemptInMs / 1000,
      },
      type: QueryTypes.UPDATE,
      transaction,
    },
  );
}

/**
 * Appends one refund history row (append-only table; no PII in details).
 * @param {{ refundId: string, source: string, eventType: string, fromStatus?: string | null,
 *   toStatus?: string | null, gatewayRefundId?: string, details?: object }} event
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertRefundEvent(event, transaction) {
  await sequelize.query(
    `INSERT INTO refund_events (refund_id, source, event_type, from_status, to_status,
                                gateway_refund_id, details)
     VALUES (:refundId, :source, :eventType, :fromStatus, :toStatus, :gatewayRefundId,
             CAST(:details AS jsonb))`,
    {
      replacements: {
        refundId: event.refundId,
        source: event.source,
        eventType: event.eventType,
        fromStatus: event.fromStatus ?? null,
        toStatus: event.toStatus ?? null,
        gatewayRefundId: event.gatewayRefundId ?? null,
        details: event.details ? JSON.stringify(event.details) : null,
      },
      type: QueryTypes.INSERT,
      transaction,
    },
  );
}
