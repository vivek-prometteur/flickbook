import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

/**
 * Inserts the VALID ticket of a booking; a second one is refused (tickets_booking_uq).
 * @param {{ id: string, bookingId: string, tokenHash: string }} values
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertTicket(values, transaction) {
  await sequelize.query(
    `INSERT INTO tickets (id, booking_id, token_hash) VALUES (:id, :bookingId, :tokenHash)`,
    { replacements: values, type: QueryTypes.INSERT, transaction },
  );
}

/**
 * @param {string} bookingId
 * @returns {Promise<{ id: string, tokenHash: string, status: string,
 *   scannedAt: Date | null } | undefined>}
 */
export async function findByBooking(bookingId) {
  const [row] = await sequelize.query(
    `SELECT id, token_hash AS "tokenHash", status, scanned_at AS "scannedAt"
     FROM tickets WHERE booking_id = :bookingId`,
    { replacements: { bookingId }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * @param {string} tokenHash
 * @returns {Promise<{ id: string, bookingId: string } | undefined>} both never change
 */
export async function findByTokenHash(tokenHash) {
  const [row] = await sequelize.query(
    `SELECT id, booking_id AS "bookingId" FROM tickets WHERE token_hash = :tokenHash`,
    { replacements: { tokenHash }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * Replaces the hash of a ticket that is still VALID.
 * @param {string} id
 * @param {string} tokenHash
 */
export async function updateTokenHash(id, tokenHash) {
  await sequelize.query(
    `UPDATE tickets SET token_hash = :tokenHash, updated_at = now()
     WHERE id = :id AND status = 'VALID'`,
    { replacements: { id, tokenHash }, type: QueryTypes.UPDATE },
  );
}

/**
 * The scan (R4): one statement, so of two scans, or a scan and a cancellation, one wins.
 * @param {string} id
 * @param {string} scannedBy user id
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Date | undefined>} when it was scanned; undefined = it was not VALID
 */
export async function markUsed(id, scannedBy, transaction) {
  const [row] = await sequelize.query(
    `UPDATE tickets
     SET status = 'USED', scanned_at = now(), scanned_by = :scannedBy, updated_at = now()
     WHERE id = :id AND status = 'VALID'
     RETURNING scanned_at AS "scannedAt"`,
    { replacements: { id, scannedBy }, type: QueryTypes.SELECT, transaction },
  );
  return row?.scannedAt;
}

/**
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<boolean>} false: it was not VALID
 */
export async function markVoid(bookingId, transaction) {
  const rows = await sequelize.query(
    `UPDATE tickets SET status = 'VOID', updated_at = now()
     WHERE booking_id = :bookingId AND status = 'VALID'
     RETURNING id`,
    { replacements: { bookingId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
}

/**
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ status: string, scannedAt: Date | null }>}
 */
export async function findState(id, transaction) {
  const [row] = await sequelize.query(
    `SELECT status, scanned_at AS "scannedAt" FROM tickets WHERE id = :id`,
    { replacements: { id }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}
