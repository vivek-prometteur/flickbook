import * as audit from '../audit/audit.service.js';
import { cancelBookingAsAdmin } from '../bookings/adminCancellation.js';
import { closePaymentAsAdmin } from '../payments/payments.overrides.js';
import { retryRefundAsAdmin } from '../refunds/refunds.overrides.js';
import * as adminService from './admin.service.js';

/** Who does it, why, and the request it came with: the same for every override. */
const override = (req) => ({
  actorUserId: req.auth.userId,
  ...req.valid.params,
  ...req.valid.body,
  requestId: req.id,
});

export async function listBookings(req, res) {
  res.json({ data: await adminService.listBookings(req.valid.query) });
}

export async function getBooking(req, res) {
  const booking = await adminService.getBooking(req.valid.params.bookingId);
  res.json({ data: { booking } });
}

export async function cancelBooking(req, res) {
  await cancelBookingAsAdmin(override(req));
  const booking = await adminService.getBooking(req.valid.params.bookingId);
  res.json({ data: { booking } });
}

export async function listPayments(req, res) {
  res.json({ data: await adminService.listPayments(req.valid.query) });
}

export async function getPayment(req, res) {
  const payment = await adminService.getPayment(req.valid.params.paymentId);
  res.json({ data: { payment } });
}

export async function closePayment(req, res) {
  await closePaymentAsAdmin(override(req));
  const payment = await adminService.getPayment(req.valid.params.paymentId);
  res.json({ data: { payment } });
}

export async function retryRefund(req, res) {
  await retryRefundAsAdmin(override(req));
  res.status(204).end();
}

export async function getReconciliationQueue(req, res) {
  res.json({ data: await adminService.getReconciliationQueue() });
}

export async function listAuditLogs(req, res) {
  res.json({ data: await audit.listEntries(req.valid.query) });
}
