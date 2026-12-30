// The support screens of an admin (S11-05): search, reconciliation queue, details. Reads only; the
// overrides (S11-06) belong to the modules that own the data and are called by the controller.
import { env } from '../../config/env.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as bookingsService from '../bookings/bookings.service.js';
import * as paymentsService from '../payments/payments.service.js';
import * as ticketsService from '../tickets/tickets.service.js';
import * as adminRepository from './admin.repository.js';

// The queue is worked from the top, so it is not paged; the total says when there is more.
const QUEUE_LIMIT = 100;

const toPage = (page, pageSize) => ({ limit: pageSize, offset: (page - 1) * pageSize });
const toPagination = (page, pageSize, count) => ({
  page,
  pageSize,
  totalItems: count,
  totalPages: Math.ceil(count / pageSize),
});

/** @param {{ search?: string, status?: string, page: number, pageSize: number }} query */
export async function listBookings({ page, pageSize, ...filters }) {
  const { rows, count } = await adminRepository.findBookings({
    ...filters,
    ...toPage(page, pageSize),
  });
  return { bookings: rows, pagination: toPagination(page, pageSize, count) };
}

/** @param {{ search?: string, status?: string, page: number, pageSize: number }} query */
export async function listPayments({ page, pageSize, ...filters }) {
  const { rows, count } = await adminRepository.findPayments({
    ...filters,
    ...toPage(page, pageSize),
  });
  return { payments: rows, pagination: toPagination(page, pageSize, count) };
}

/**
 * A payment, who made it, what became of it, and its history with its refund's.
 * @param {string} paymentId
 */
export async function getPayment(paymentId) {
  const payment = await adminRepository.findPayment(paymentId);
  if (!payment) {
    throw new AppError({
      code: ErrorCodes.PAYMENT_NOT_FOUND,
      status: 404,
      message: 'Payment not found',
    });
  }
  return { ...payment, history: await adminRepository.findPaymentHistory(paymentId) };
}

/**
 * A booking as sold, with its customer, ticket state, payment and history. Never the ticket's
 * token: that is the customer's.
 * @param {string} bookingId
 */
export async function getBooking(bookingId) {
  const {
    userId: _userId,
    showId: _showId,
    ...booking
  } = await bookingsService.describeBooking(bookingId);
  const [ticket, paymentId] = await Promise.all([
    ticketsService.getTicketState(bookingId),
    paymentsService.getPaymentIdOfBooking(bookingId),
  ]);
  const { user, booking: _booking, ...payment } = await getPayment(paymentId);
  return { ...booking, user, ticket, payment };
}

/** Everything about money that needs a person, oldest first, at most 100 of each. */
export async function getReconciliationQueue() {
  const [payments, refunds] = await Promise.all([
    adminRepository.findPaymentsToReconcile({
      olderThanMs: env.PAYMENT_RECONCILE_AFTER_MS,
      limit: QUEUE_LIMIT,
    }),
    adminRepository.findRefundsToReconcile({ limit: QUEUE_LIMIT }),
  ]);
  return {
    payments: payments.rows,
    paymentsTotal: payments.count,
    refunds: refunds.rows,
    refundsTotal: refunds.count,
  };
}
