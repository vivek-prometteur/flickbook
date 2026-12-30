// Tickets (S11-01, S11-02; R4). Called by the bookings module; scanning is in ticketScan.js,
// which itself needs bookings, so that no two files import each other.
import { randomUUID } from 'node:crypto';
import { TicketStatus } from './ticket.model.js';
import * as ticketsRepository from './tickets.repository.js';
import { hashToken, tokenOf } from './ticketToken.js';

export { TicketStatus } from './ticket.model.js';

/**
 * Issues the ticket of a new booking, in the transaction that confirms it: there is never a
 * booking without one.
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 */
export async function issueTicket(bookingId, transaction) {
  const id = randomUUID();
  await ticketsRepository.insertTicket(
    { id, bookingId, tokenHash: hashToken(tokenOf(id)) },
    transaction,
  );
}

/**
 * Makes a cancelled booking's ticket worthless, in the transaction that cancels it. The ticket
 * row decides between this and a scan at the same moment (12.5.11).
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<boolean>} false: it was already scanned, and stays USED
 */
export function voidTicket(bookingId, transaction) {
  return ticketsRepository.markVoid(bookingId, transaction);
}

/**
 * @param {string} bookingId
 * @returns {Promise<{ status: string, scannedAt: string | null }>}
 */
export async function getTicketState(bookingId) {
  const ticket = await ticketsRepository.findByBooking(bookingId);
  if (!ticket) throw new Error(`Booking ${bookingId} has no ticket`);
  return { status: ticket.status, scannedAt: ticket.scannedAt?.toISOString() ?? null };
}

/**
 * A booking's ticket with its token, any time (12.5.6, 12.5.8). No token once it is VOID: there is
 * nothing to show at the door. The caller has checked that the booking is the customer's.
 * When the stored hash is not that of our token (the booking is older than tickets, or the
 * server key was changed) the hash is replaced: this QR code works and an older one does not.
 * @param {string} bookingId
 * @returns {Promise<{ status: string, token: string | null, scannedAt: string | null }>}
 */
export async function getTicket(bookingId) {
  const ticket = await ticketsRepository.findByBooking(bookingId);
  if (!ticket) throw new Error(`Booking ${bookingId} has no ticket`);
  const token = tokenOf(ticket.id);
  const tokenHash = hashToken(token);
  if (ticket.status === TicketStatus.VALID && ticket.tokenHash !== tokenHash) {
    await ticketsRepository.updateTokenHash(ticket.id, tokenHash);
  }
  return {
    status: ticket.status,
    token: ticket.status === TicketStatus.VOID ? null : token,
    scannedAt: ticket.scannedAt?.toISOString() ?? null,
  };
}
