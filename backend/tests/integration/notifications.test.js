// Emails to customers (S10-07; spec 12.2.6, 12.5.7, 12.6.5, 12.7.17). Real PostgreSQL, the real
// Nodemailer, and a small mail server of our own that can be down or refuse an address.
import { DateTime } from 'luxon';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { env } from '../../src/config/env.js';
import { logger } from '../../src/config/logger.js';
import { closeRedis, connectRedis } from '../../src/config/redis.js';
import { createMigrator } from '../../src/database/migrator.js';
import { cancelBooking } from '../../src/modules/bookings/bookingCancellation.js';
import { settleCancelledShows } from '../../src/modules/bookings/showCancellation.js';
import { sendDueNotifications } from '../../src/modules/notifications/notifications.sender.js';
import { publishDueEvents } from '../../src/modules/outbox/outbox.publisher.js';
import { confirmPaidPayment } from '../../src/modules/payments/payments.service.js';
import { applyRefundReport } from '../../src/modules/refunds/refunds.outcome.js';
import { createReservation } from '../../src/modules/reservations/reservations.service.js';
import { cancelShow, rescheduleShow } from '../../src/modules/shows/shows.service.js';
import { createOutboxSubscribers } from '../../src/outboxSubscribers.js';
import { closeQueues } from '../../src/shared/queue/queues.js';
import { createFakeSmtp } from './helpers/fakeSmtp.js';
import {
  bookableShow,
  capturedPayment,
  cleanupSeeded,
  customers,
  expire,
  silentLogger,
  sql,
} from './helpers/reservationFixtures.js';

const SMTP_PORT = Number(new URL(env.SMTP_URL).port);
let smtp;
let adminId;

const publish = () => publishDueEvents(createOutboxSubscribers({ broadcast: async () => {} }));

/** Dispatches the events, then runs the sender until it has nothing due. */
async function deliver() {
  await publish();
  return sendDueNotifications();
}

beforeAll(async () => {
  await createMigrator(sequelize, silentLogger).up();
  await connectRedis(silentLogger);
  [{ id: adminId }] = await sql(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ('notifications-test-admin@example.com', 'x', 'Test admin', 'ADMIN')
     ON CONFLICT (email) DO UPDATE SET role = 'ADMIN' RETURNING id`,
  );
});

beforeEach(async () => {
  smtp = createFakeSmtp();
  await smtp.start(SMTP_PORT);
  await deliver(); // whatever an earlier test left behind
  smtp.mails.length = 0;
});

afterEach(async () => {
  await smtp.stop();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupSeeded();
  await closeQueues();
  await closeRedis();
  await closeDatabase();
});

async function book(showId, seatIds) {
  const [userId] = await customers(1);
  const { id: reservationId } = await createReservation({ userId, showId, seatIds });
  const payment = await capturedPayment(reservationId, seatIds.length);
  const { bookingId } = await confirmPaidPayment(payment.id);
  const [{ reference, email }] = await sql(
    `SELECT b.reference, u.email FROM bookings b JOIN users u ON u.id = b.user_id
     WHERE b.id = :bookingId`,
    { bookingId },
  );
  return { userId, reservationId, payment, bookingId, reference, email };
}

const mailsTo = (email) => smtp.mails.filter((mail) => mail.to === email);
const rowsOf = (userId) =>
  sql(
    `SELECT id, type, status, attempts, last_error AS "error", sent_at AS "sentAt"
     FROM notifications WHERE user_id = :userId ORDER BY created_at, type`,
    { userId },
  );
const makeDue = (userId) =>
  sql(`UPDATE notifications SET next_attempt_at = now() WHERE user_id = :userId RETURNING id`, {
    userId,
  });

it('confirms a booking by email once, also when the event is delivered again', async () => {
  const { showId, seatIds } = await bookableShow(2);
  const booking = await book(showId, seatIds);
  await deliver();
  await sql(
    `UPDATE outbox_events SET status = 'PENDING', published_at = NULL, next_attempt_at = now()
     WHERE aggregate_id = :id RETURNING id`,
    { id: booking.bookingId },
  );
  await deliver();

  const mails = mailsTo(booking.email);
  expect(mails).toHaveLength(1);
  const [row] = await rowsOf(booking.userId);
  expect(row).toMatchObject({ type: 'BOOKING_CONFIRMED', status: 'SENT', attempts: 1 });
  expect(row.sentAt).toBeInstanceOf(Date);
  expect(mails[0].messageId).toBe(`<${row.id}@flickbook>`);
  expect(mails[0].subject).toContain(booking.reference);
  expect(mails[0].text).toContain('Seats: A1, A2');
  // 2 × ₹200 and 2 × ₹30 fee.
  expect(mails[0].text).toMatch(/Paid: ₹\s?460\.00/);
});

it('retries while the mail server is down, then gives up; the booking is not touched', async () => {
  const { showId, seatIds } = await bookableShow(2);
  const booking = await book(showId, [seatIds[0]]);
  const waiting = await book(showId, [seatIds[1]]);
  const stored = () =>
    sql(
      `SELECT b.status, b.updated_at AS "bookingAt", p.status AS "payment",
              p.updated_at AS "paymentAt"
       FROM bookings b JOIN payments p ON p.booking_id = b.id WHERE b.id = :id`,
      { id: booking.bookingId },
    );
  const before = await stored();
  await publish();
  await sql(
    `UPDATE notifications SET next_attempt_at = now() + interval '1 hour'
     WHERE user_id = :userId RETURNING id`,
    { userId: waiting.userId },
  );
  await smtp.stop();
  vi.spyOn(logger, 'warn').mockImplementation(() => {});
  const alerts = vi.spyOn(logger, 'error').mockImplementation(() => {});

  for (let attempt = 1; attempt <= env.NOTIFICATION_MAX_ATTEMPTS; attempt += 1) {
    expect(await sendDueNotifications()).toEqual({ sent: 0, skipped: 0, failed: 1 });
    const [row] = await rowsOf(booking.userId);
    const last = attempt === env.NOTIFICATION_MAX_ATTEMPTS;
    expect(row).toMatchObject({ status: last ? 'FAILED' : 'PENDING', attempts: attempt });
    // Not due again at once: it waits.
    expect(await sendDueNotifications()).toEqual({ sent: 0, skipped: 0, failed: 0 });
    if (!last) await makeDue(booking.userId);
  }
  expect(alerts).toHaveBeenCalledTimes(1);
  expect(alerts.mock.calls[0][0]).toMatchObject({ alert: 'NOTIFICATION_FAILED' });
  expect(await stored()).toEqual(before);

  // Back again: what was still waiting is sent, the given-up one is not.
  await smtp.start(SMTP_PORT);
  await makeDue(waiting.userId);
  await makeDue(booking.userId);
  expect(await sendDueNotifications()).toMatchObject({ sent: 1, failed: 0 });
  expect(mailsTo(waiting.email)).toHaveLength(1);
  expect(mailsTo(booking.email)).toHaveLength(0);
});

it('stops the run when the server is down, so the other emails keep their attempts', async () => {
  const { showId, seatIds } = await bookableShow(3);
  const bookings = [];
  for (const seatId of seatIds) bookings.push(await book(showId, [seatId]));
  await publish();
  await smtp.stop();
  vi.spyOn(logger, 'warn').mockImplementation(() => {});
  await sendDueNotifications();
  const attempts = [];
  for (const { userId } of bookings) attempts.push((await rowsOf(userId))[0].attempts);
  expect(attempts.sort()).toEqual([0, 0, 1]);
  await smtp.start(SMTP_PORT);
  for (const { userId } of bookings) await makeDue(userId);
  expect(await sendDueNotifications()).toMatchObject({ sent: 3 });
});

it('goes on with the others when one address is refused, and stores no address', async () => {
  const { showId, seatIds } = await bookableShow(2);
  const refused = await book(showId, [seatIds[0]]);
  const fine = await book(showId, [seatIds[1]]);
  smtp.refuse.add(refused.email);
  const warnings = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  expect(await deliver()).toEqual({ sent: 1, skipped: 0, failed: 1 });
  expect(mailsTo(fine.email)).toHaveLength(1);
  const [row] = await rowsOf(refused.userId);
  expect(row).toMatchObject({ status: 'PENDING', error: 'SMTP EENVELOPE 550' });
  const [{ err }] = warnings.mock.calls[0];
  expect(`${err.stack} ${JSON.stringify(err)} ${err.cause ?? ''}`).not.toContain(refused.email);
});

it('does not confirm a booking that was cancelled before the email could go out', async () => {
  const { showId, seatIds } = await bookableShow(1);
  const booking = await book(showId, seatIds);
  await publish();
  await cancelBooking(booking);
  await deliver();
  const byType = Object.fromEntries(
    (await rowsOf(booking.userId)).map((row) => [row.type, row.status]),
  );
  // The customer cancelled: one email, about the refund, and none about a cancelled show.
  expect(byType).toEqual({ BOOKING_CONFIRMED: 'SKIPPED', REFUND_INITIATED: 'SENT' });
  const [mail, ...rest] = mailsTo(booking.email);
  expect(rest).toEqual([]);
  expect(mail.text).toContain(booking.reference);
  expect(mail.text).toMatch(/refund of ₹\s?200\.00/); // the fee is kept (D8)
});

it('tells every customer of a cancelled show, with the full refund', async () => {
  const { showId, seatIds } = await bookableShow(2);
  const bookings = [await book(showId, [seatIds[0]]), await book(showId, [seatIds[1]])];
  await deliver();
  smtp.mails.length = 0;
  await cancelShow({ actorUserId: adminId, showId, version: 1, reason: 'Projector failure' });
  await settleCancelledShows();
  await deliver();
  for (const { email } of bookings) {
    const mails = mailsTo(email);
    expect(mails.map((mail) => mail.subject.split(':')[0]).sort()).toEqual([
      'Refund started',
      'Show cancelled',
    ]);
    const cancelled = mails.find((mail) => mail.subject.startsWith('Show'));
    expect(cancelled.text).toMatch(/full amount back, ₹\s?230\.00/);
    expect(cancelled.text).not.toContain('Projector'); // the reason is internal
  }
});

it('tells only the affected bookings about a new time, once per change', async () => {
  const { showId, seatIds } = await bookableShow(4);
  const affected = await book(showId, [seatIds[0]]);
  const cancelled = await book(showId, [seatIds[1]]);
  await cancelBooking(cancelled);
  const [holder] = await customers(1);
  await createReservation({ userId: holder, showId, seatIds: [seatIds[2]] });
  await deliver();
  smtp.mails.length = 0;

  const start = DateTime.now().setZone('Asia/Kolkata').plus({ days: 5 }).set({ hour: 19 });
  const move = (version, minute) =>
    rescheduleShow({
      actorUserId: adminId,
      showId,
      version,
      localStart: start.set({ minute }).toFormat("yyyy-MM-dd'T'HH:mm"),
      reason: 'Test',
    });
  await move(1, 30);
  const later = await book(showId, [seatIds[3]]); // already at the new time
  await deliver();

  const [mail, ...rest] = mailsTo(affected.email);
  expect(rest).toEqual([]);
  expect(mail.subject).toMatch(/^New show time/);
  const day = start.setLocale('en-IN').toFormat('d LLL yyyy');
  expect(mail.text).toMatch(new RegExp(`New time: .*${day} at 7:30\\s?pm`, 'i'));
  expect(mail.text).toContain('Old time: ');
  expect(mailsTo(cancelled.email)).toEqual([]);
  expect(mailsTo(later.email).map((m) => m.subject.split(':')[0])).toEqual(['Booking confirmed']);

  // Same start again: nothing changed for the customer. Another start: another email.
  await move(2, 30);
  await deliver();
  expect(mailsTo(affected.email)).toHaveLength(1);
  await move(3, 45);
  await deliver();
  expect(mailsTo(affected.email)).toHaveLength(2);
  expect(mailsTo(later.email)).toHaveLength(2);
});

it('writes about a refund when it starts and when it is completed, also without a booking', async () => {
  const { showId, seatIds } = await bookableShow(1);
  const [userId] = await customers(1);
  const { id: reservationId } = await createReservation({ userId, showId, seatIds });
  await expire(reservationId);
  const payment = await capturedPayment(reservationId, 1);
  const { refundId } = await confirmPaidPayment(payment.id); // too late: refunded (D5)
  await deliver();

  await sql(`UPDATE refunds SET status = 'PROCESSING' WHERE id = :refundId RETURNING id`, {
    refundId,
  });
  await sequelize.transaction((transaction) =>
    applyRefundReport(
      {
        paymentId: payment.id,
        gatewayRefund: {
          refundId: `rfnd_${refundId.slice(0, 14)}`,
          receipt: refundId,
          status: 'processed',
          amountPaise: payment.amountPaise,
          currency: 'INR',
        },
      },
      transaction,
    ),
  );
  await deliver();
  const [{ email }] = await sql(`SELECT email FROM users WHERE id = :userId`, { userId });
  const mails = mailsTo(email);
  expect(mails.map((mail) => mail.subject.split(':')[0])).toEqual([
    'Refund started',
    'Refund completed',
  ]);
  expect(mails[0].text).toContain('after your seat hold had ended');
  for (const mail of mails) expect(mail.text).toMatch(/₹\s?230\.00/);
});
