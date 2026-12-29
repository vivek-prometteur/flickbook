// Show cancellation tests (S9-07; spec 12.2.5, 12.5.3, 12.6.6, 12.6.7, 12.8.4; D10). Real
// PostgreSQL, never mocked. The settling job's function is called directly; for the crash test it
// runs in a process of its own, which is killed in the middle of a booking.
// Run it after any change to shows, reservations, payments, bookings or refunds.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { logger } from '../../src/config/logger.js';
import { closeRedis, connectRedis } from '../../src/config/redis.js';
import { createMigrator } from '../../src/database/migrator.js';
import { signAccessToken } from '../../src/modules/auth/accessToken.js';
import { cancelBooking } from '../../src/modules/bookings/bookingCancellation.js';
import { settleCancelledShows } from '../../src/modules/bookings/showCancellation.js';
import { confirmPaidPayment } from '../../src/modules/payments/payments.service.js';
import { createReservation } from '../../src/modules/reservations/reservations.service.js';
import { cancelShow } from '../../src/modules/shows/shows.service.js';
import { closeQueues } from '../../src/shared/queue/queues.js';
import {
  bookableShow,
  capturedPayment,
  cleanupSeeded,
  customers,
  outcome,
  seatState,
  silentLogger,
  sql,
} from './helpers/reservationFixtures.js';

const BACKEND = fileURLToPath(new URL('../../', import.meta.url));
const REASON = 'Projector failure';
let app;
let adminId;

beforeAll(async () => {
  await createMigrator(sequelize, silentLogger).up();
  await connectRedis(silentLogger);
  app = createApp({ logger, corsOrigins: ['http://localhost:5173'], readinessChecks: {} });
  // One fixed admin, never deleted: audit_logs rows are append-only and refer to it.
  [{ id: adminId }] = await sql(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ('show-cancellation-test-admin@example.com', 'x', 'Test admin', 'ADMIN')
     ON CONFLICT (email) DO UPDATE SET role = 'ADMIN' RETURNING id`,
  );
});

afterAll(async () => {
  await cleanupSeeded();
  await closeQueues();
  await closeRedis();
  await closeDatabase();
});

const cancel = (showId) => cancelShow({ actorUserId: adminId, showId, version: 1, reason: REASON });

async function hold(showId, seatIds) {
  const [userId] = await customers(1);
  const { id: reservationId } = await createReservation({ userId, showId, seatIds });
  return { userId, reservationId };
}

async function book(showId, seatIds) {
  const held = await hold(showId, seatIds);
  const payment = await capturedPayment(held.reservationId, seatIds.length);
  const { bookingId } = await confirmPaidPayment(payment.id);
  return { ...held, payment, bookingId };
}

/** Every booking of the show in the order the job takes them, with all that must agree. */
function bookingsOf(showId) {
  return sql(
    `SELECT b.id, b.status, p.amount_paise AS "paidPaise",
            f.amount_paise AS "refundPaise", f.reason,
            (SELECT count(*)::int FROM booking_seats bs
             WHERE bs.booking_id = b.id AND bs.status = 'CONFIRMED') AS "confirmedLines",
            (SELECT count(*)::int FROM show_seats ss
             WHERE ss.reservation_id = b.reservation_id) AS "seatsTaken"
     FROM bookings b JOIN payments p ON p.booking_id = b.id
     LEFT JOIN refunds f ON f.payment_id = p.id
     WHERE b.show_id = :showId ORDER BY b.id`,
    { showId },
  );
}

/** Cancelled with 100% refund, fee included (D10), or not touched at all: never in between. */
function expectWhole(row, status) {
  const done = status === 'CANCELLED';
  expect(row).toMatchObject({
    status,
    refundPaise: done ? row.paidPaise : null,
    reason: done ? 'SHOW_CANCELLED' : null,
    confirmedLines: done ? 0 : 1,
    seatsTaken: done ? 0 : 1,
  });
}

async function expectAllSeatsFree(showId) {
  for (const seat of (await seatState(showId)).values()) {
    expect(seat).toMatchObject({ status: 'AVAILABLE', reservationId: null });
  }
}

it('lets only an admin cancel, on the current version, and audits it once', async () => {
  const { showId, seatIds } = await bookableShow(1);
  const [customer] = await customers(1);
  const post = (body, user = { id: adminId, role: 'ADMIN' }) =>
    request(app)
      .post(`/api/v1/admin/shows/${showId}/cancel`)
      .set('Authorization', `Bearer ${signAccessToken(user).accessToken}`)
      .send(body);
  const valid = { version: 1, reason: REASON };

  expect((await post(valid, { id: customer, role: 'CUSTOMER' })).status).toBe(403);
  expect((await post({ version: 1 })).status).toBe(400);
  expect((await post({ ...valid, version: 7 })).body.error.code).toBe('SHOW_VERSION_CONFLICT');

  const responses = await Promise.all([post(valid), post(valid), post(valid)]);
  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(response.body.data.show).toMatchObject({ status: 'CANCELLED', version: 2 });
  }
  expect(
    await sql(
      `SELECT action, reason, actor_user_id AS "actor" FROM audit_logs WHERE entity_id = :showId`,
      { showId },
    ),
  ).toEqual([{ action: 'show.cancelled', reason: REASON, actor: adminId }]);
  await expect(hold(showId, seatIds)).rejects.toMatchObject({ code: 'SHOW_NOT_BOOKABLE' });
});

it('refuses to cancel a show that has started', async () => {
  const { showId } = await bookableShow(1);
  await sql(
    `UPDATE shows SET start_time = now() - interval '1 minute' WHERE id = :showId RETURNING id`,
    { showId },
  );
  await expect(cancel(showId)).rejects.toMatchObject({ code: 'SHOW_NOT_CANCELLABLE' });
});

it('releases the holds, refunds every booking in full, and does nothing the second time', async () => {
  const { showId, seatIds } = await bookableShow(4);
  await book(showId, [seatIds[0]]);
  await book(showId, [seatIds[1]]);
  const held = await hold(showId, [seatIds[2]]);
  const other = await bookableShow(1);
  await book(other.showId, other.seatIds);
  await cancel(showId);
  await settleCancelledShows();

  const settled = await bookingsOf(showId);
  expect(settled).toHaveLength(2);
  for (const row of settled) expectWhole(row, 'CANCELLED');
  await expectAllSeatsFree(showId);
  expectWhole((await bookingsOf(other.showId))[0], 'CONFIRMED');

  expect(await settleCancelledShows()).toEqual({
    holdsReleased: 0,
    bookingsCancelled: 0,
    errors: 0,
  });

  // The payment of the released hold arrives now: refunded, not booked.
  const late = await capturedPayment(held.reservationId, 1);
  expect(await confirmPaidPayment(late.id)).toMatchObject({
    outcome: 'SHOW_NOT_SCHEDULED',
    refundId: expect.any(String),
  });
  expect(await bookingsOf(showId)).toHaveLength(2);
});

it('is safe to rerun after the worker process was killed in the middle of a booking', async () => {
  const { showId, seatIds } = await bookableShow(5);
  for (const seatId of seatIds) await book(showId, [seatId]);
  await cancel(showId);
  const before = await bookingsOf(showId);

  // The job stops halfway through the third booking's writes: its seats are released and the
  // booking is cancelled, both uncommitted, when it needs the seat line that is locked here.
  const blocker = await sequelize.transaction();
  let worker;
  try {
    await sequelize.query(`SELECT id FROM booking_seats WHERE booking_id = :id FOR UPDATE`, {
      replacements: { id: before[2].id },
      transaction: blocker,
    });
    worker = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { settleCancelledShows } from './src/modules/bookings/showCancellation.js';
         await settleCancelledShows();`,
      ],
      { cwd: BACKEND, env: { ...process.env, DB_LOCK_TIMEOUT_MS: '5000' }, stdio: 'ignore' },
    );
    await vi.waitFor(
      async () => {
        const waiting = await sql(
          `SELECT pid FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'
             AND query LIKE '%UPDATE booking_seats%'`,
        );
        expect(waiting).toHaveLength(1);
      },
      { timeout: 10000, interval: 20 },
    );
    const exited = once(worker, 'exit');
    worker.kill('SIGKILL');
    await exited;
  } finally {
    worker?.kill('SIGKILL');
    await blocker.rollback();
  }

  // Two bookings finished, the interrupted one and the rest untouched.
  const crashed = await bookingsOf(showId);
  crashed.forEach((row, index) => expectWhole(row, index < 2 ? 'CANCELLED' : 'CONFIRMED'));

  // PostgreSQL may need a moment to notice the dead connection; until then its row is skipped.
  await vi.waitFor(
    async () => {
      await settleCancelledShows();
      for (const row of await bookingsOf(showId)) expectWhole(row, 'CANCELLED');
    },
    { timeout: 10000, interval: 100 },
  );
  expect(await bookingsOf(showId)).toHaveLength(5);
  await expectAllSeatsFree(showId);
}, 40000);

it('finishes the other bookings when one cannot be cancelled, and that one later', async () => {
  const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => {});
  const { showId, seatIds } = await bookableShow(3);
  const bookings = [];
  for (const seatId of seatIds) bookings.push(await book(showId, [seatId]));
  await cancel(showId);
  const broken = bookings[1];
  const setSeat = (status, reservationId) =>
    sql(
      `UPDATE show_seats SET status = :status, reservation_id = :reservationId
       WHERE show_id = :showId AND seat_id = :seatId RETURNING id`,
      { status, reservationId, showId, seatId: seatIds[1] },
    );

  await setSeat('AVAILABLE', null); // our data disagrees: a booking without its seat
  expect(await settleCancelledShows()).toMatchObject({ bookingsCancelled: 2, errors: 1 });
  const row = (await bookingsOf(showId)).find(({ id }) => id === broken.bookingId);
  expect(row).toMatchObject({ status: 'CONFIRMED', refundPaise: null, confirmedLines: 1 });

  await setSeat('BOOKED', broken.reservationId); // repaired
  expect(await settleCancelledShows()).toMatchObject({ bookingsCancelled: 1, errors: 0 });
  for (const settled of await bookingsOf(showId)) expectWhole(settled, 'CANCELLED');
  errorLog.mockRestore();
});

it('ends clean when the cancellation meets holds, payments and customers cancelling', async () => {
  for (let round = 0; round < 8; round += 1) {
    const { showId, seatIds } = await bookableShow(3);
    const booked = await book(showId, [seatIds[0]]);
    const held = await hold(showId, [seatIds[1]]);
    const payment = await capturedPayment(held.reservationId, 1);
    const results = await Promise.allSettled([
      cancel(showId),
      confirmPaidPayment(payment.id),
      hold(showId, [seatIds[2]]),
      cancelBooking({ userId: booked.userId, bookingId: booked.bookingId }),
      settleCancelledShows(),
      settleCancelledShows(),
    ]);
    const allowed = ['SHOW_NOT_BOOKABLE', 'BOOKING_CANCELLATION_CLOSED'];
    expect(outcome(results, allowed).unexpected).toEqual([]);
    await settleCancelledShows();

    const refunds = await sql(
      `SELECT f.reason, f.amount_paise AS "amount", p.amount_paise AS "paid",
              p.subtotal_paise AS "subtotal"
       FROM refunds f JOIN payments p ON p.id = f.payment_id WHERE p.id IN (:ids)`,
      { ids: [booked.payment.id, payment.id] },
    );
    expect(refunds).toHaveLength(2);
    for (const { reason, amount, paid, subtotal } of refunds) {
      expect(amount).toBe(reason === 'BOOKING_CANCELLED' ? subtotal : paid);
    }
    for (const { status } of await bookingsOf(showId)) expect(status).toBe('CANCELLED');
    await expectAllSeatsFree(showId);
  }
}, 40000);
