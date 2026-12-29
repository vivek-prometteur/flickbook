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

/**
 * The payment's refund for its owner (S9-06).
 * @param {string} paymentId
 */
export async function findDetailByPayment(paymentId) {
  const [row] = await sequelize.query(
    `SELECT id, status, reason, amount_paise AS "amountPaise", currency FROM refunds
     WHERE payment_id = :paymentId`,
    { replacements: { paymentId }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * What a refund's email needs (S10-05).
 * @param {string} refundId
 * @returns {Promise<{ paymentId: string, reason: string, amountPaise: number } | undefined>}
 */
export async function findById(refundId) {
  const [row] = await sequelize.query(
    `SELECT payment_id AS "paymentId", reason, amount_paise AS "amountPaise" FROM refunds
     WHERE id = :refundId`,
    { replacements: { refundId }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * When a refund first reached each status, oldest first (S9-06). Uses
 * refund_events_refund_created_idx.
 * @param {string} refundId
 * @returns {Promise<Array<{ status: string, at: Date }>>}
 */
export function findStatusTimes(refundId) {
  return sequelize.query(
    `SELECT to_status AS status, min(created_at) AS at FROM refund_events
     WHERE refund_id = :refundId AND to_status IS NOT NULL
     GROUP BY to_status ORDER BY at`,
    { replacements: { refundId }, type: QueryTypes.SELECT },
  );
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
 * Locks the refund of a payment FOR UPDATE; at most one (refunds_payment_uq).
 * @param {string} paymentId
 * @param {import('sequelize').Transaction} transaction
 */
export async function lockRefundByPayment(paymentId, transaction) {
  const [row] = await sequelize.query(
    `SELECT ${REFUND_COLUMNS} FROM refunds WHERE payment_id = :paymentId FOR UPDATE`,
    { replacements: { paymentId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Sets when a locked refund's next attempt is due.
 * @param {string} refundId
 * @param {number} inMs
 * @param {import('sequelize').Transaction} transaction
 */
export async function scheduleNextAttempt(refundId, inMs, transaction) {
  await sequelize.query(
    `UPDATE refunds SET next_attempt_at = now() + make_interval(secs => :seconds),
                        updated_at = now()
     WHERE id = :refundId`,
    { replacements: { refundId, seconds: inMs / 1000 }, type: QueryTypes.UPDATE, transaction },
  );
}

/**
 * Claims the refund most overdue for a check with Razorpay (S9-04): accepted there but not
 * finished, or waiting for a person; never checked and unchanged for `afterMs`, or past its
 * next_reconcile_at. In one statement it counts the check and moves next_reconcile_at ahead
 * (afterMs, doubled per earlier check, at most maxWaitMs). A locked row is skipped.
 * @param {{ afterMs: number, maxWaitMs: number }} params
 */
export async function claimRefundToReconcile({ afterMs, maxWaitMs }) {
  const dueAt = `COALESCE(next_reconcile_at, updated_at + make_interval(secs => :after))`;
  const [row] = await sequelize.query(
    `UPDATE refunds
     SET next_reconcile_at = now() + make_interval(
           secs => LEAST(:after * power(2, LEAST(reconcile_attempts, 30)), :maxWait)),
         reconcile_attempts = reconcile_attempts + 1
     WHERE id = (
       SELECT id FROM refunds
       WHERE (status = 'REQUIRES_RECONCILIATION'
              OR (status = 'PROCESSING' AND gateway_refund_id IS NOT NULL))
         AND ${dueAt} <= now()
       ORDER BY ${dueAt}
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING ${REFUND_COLUMNS}`,
    {
      replacements: { after: afterMs / 1000, maxWait: maxWaitMs / 1000 },
      type: QueryTypes.SELECT,
    },
  );
  return row;
}

/**
 * The last check got no answer: it does not count, and the next one is due in `inMs`.
 * @param {string} refundId
 * @param {{ inMs: number }} params
 */
export async function takeBackReconcileAttempt(refundId, { inMs }) {
  await sequelize.query(
    `UPDATE refunds
     SET next_reconcile_at = LEAST(next_reconcile_at, now() + make_interval(secs => :seconds)),
         reconcile_attempts = GREATEST(reconcile_attempts - 1, 0)
     WHERE id = :refundId`,
    { replacements: { refundId, seconds: inMs / 1000 }, type: QueryTypes.UPDATE },
  );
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
 *   toStatus?: string | null, gatewayRefundId?: string, details?: object,
 *   webhookEventId?: string }} event
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertRefundEvent(event, transaction) {
  await sequelize.query(
    `INSERT INTO refund_events (refund_id, source, event_type, from_status, to_status,
                                gateway_refund_id, details,
                                webhook_event_id)
     VALUES (:refundId, :source, :eventType, :fromStatus, :toStatus, :gatewayRefundId,
             CAST(:details AS jsonb), :webhookEventId)`,
    {
      replacements: {
        refundId: event.refundId,
        source: event.source,
        eventType: event.eventType,
        fromStatus: event.fromStatus ?? null,
        toStatus: event.toStatus ?? null,
        gatewayRefundId: event.gatewayRefundId ?? null,
        details: event.details ? JSON.stringify(event.details) : null,
        webhookEventId: event.webhookEventId ?? null,
      },
      type: QueryTypes.INSERT,
      transaction,
    },
  );
}
