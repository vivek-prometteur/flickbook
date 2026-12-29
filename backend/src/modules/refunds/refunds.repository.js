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
