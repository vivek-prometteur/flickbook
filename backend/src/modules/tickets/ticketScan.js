// Scanning a ticket at the door (S11-03; R4, D12; spec 12.5.4, 12.5.5, 12.5.11).
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import * as bookingsService from '../bookings/bookings.service.js';
import * as showsService from '../shows/shows.service.js';
import * as usersService from '../users/users.service.js';
import { TicketStatus } from './ticket.model.js';
import * as ticketsRepository from './tickets.repository.js';
import { hashToken } from './ticketToken.js';

const refuse = (code, message, { status = 409, details } = {}) =>
  new AppError({ code, status, message, details });

const cancelled = () => refuse(ErrorCodes.TICKET_CANCELLED, 'This booking was cancelled');

/**
 * Admits the holder of a ticket, once. Nothing changes unless it succeeds.
 * - The caller must be THEATRE_STAFF with a theatre, read from the database, not from the access
 *   token: someone moved or demoted a minute ago cannot scan any more → 403 STAFF_THEATRE_MISSING.
 * - Unknown token, however wrong → 404 TICKET_NOT_FOUND.
 * - Another theatre's ticket → 403 TICKET_OTHER_THEATRE.
 * - Booking or show cancelled → 409 TICKET_CANCELLED, also in the seconds before the cancelled
 *   show's bookings are settled (S9-05).
 * - The show is over → 409 TICKET_SHOW_OVER.
 * - Scanned before → 409 TICKET_ALREADY_USED with the time.
 * Lock order: show FOR SHARE → ticket. A cancellation takes booking → payment → show → seats →
 * ticket, so there is no cycle, and whichever gets the ticket row first wins (12.5.11).
 * @param {{ staffUserId: string, token: string }} params
 * @returns {Promise<object>} what staff need to let people in; nothing about the customer
 */
export async function scanTicket({ staffUserId, token }) {
  const theatreId = await usersService.getStaffTheatre(staffUserId);
  if (!theatreId) {
    throw refuse(ErrorCodes.STAFF_THEATRE_MISSING, 'You are not assigned to a theatre', {
      status: 403,
    });
  }
  const ticket = await ticketsRepository.findByTokenHash(hashToken(token));
  if (!ticket) {
    throw refuse(ErrorCodes.TICKET_NOT_FOUND, 'This is not a valid ticket', { status: 404 });
  }
  const { reference, show, seats } = await bookingsService.describeBooking(ticket.bookingId);
  if (show.theatre.id !== theatreId) {
    throw refuse(ErrorCodes.TICKET_OTHER_THEATRE, 'This ticket is for another theatre', {
      status: 403,
    });
  }

  const scannedAt = await withLockRetry(
    () =>
      sequelize.transaction((transaction) => useTicket({ ticket, show, staffUserId }, transaction)),
    {
      label: 'tickets:scan',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    },
  );
  logger.info({ bookingId: ticket.bookingId, staffUserId }, 'Ticket scanned');
  return { reference, scannedAt: scannedAt.toISOString(), show, seats };
}

async function useTicket({ ticket, show, staffUserId }, transaction) {
  await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
  const { ShowStatus } = showsService;
  const { status: showStatus } = await showsService.lockShow(show.id, transaction);
  if (showStatus === ShowStatus.SCHEDULED) {
    const scannedAt = await ticketsRepository.markUsed(ticket.id, staffUserId, transaction);
    if (scannedAt) return scannedAt;
  }
  const state = await ticketsRepository.findState(ticket.id, transaction);
  if (state.status === TicketStatus.USED) {
    throw refuse(ErrorCodes.TICKET_ALREADY_USED, 'This ticket was already used', {
      details: { scannedAt: state.scannedAt.toISOString() },
    });
  }
  if (state.status === TicketStatus.VOID || showStatus === ShowStatus.CANCELLED) throw cancelled();
  throw refuse(ErrorCodes.TICKET_SHOW_OVER, 'This show is over');
}
