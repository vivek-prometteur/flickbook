// Booking confirmation concurrency suite (S8-08; CLAUDE.md §4.2, §4.7, §6; spec §9.2, 12.3, 12.4).
// Real PostgreSQL, never mocked: the guarantees under test are row locks, lock order and unique
// indexes. The worker is not started; its functions (webhook processing, confirm job, expiry job,
// sweeper, reconciliation) are called directly, so each test controls what overlaps. Razorpay is
// never called: payments and signed-and-stored webhooks are seeded in SQL.
// Run it after any change to reservations, payments, bookings or refunds.
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { env } from '../../src/config/env.js';
import { createMigrator } from '../../src/database/migrator.js';
import { reconcilePayments } from '../../src/modules/payments/payments.reconciliation.js';
import { confirmPaidPayment } from '../../src/modules/payments/payments.service.js';
import { processWebhookEvent } from '../../src/modules/payments/payments.webhooks.js';
import {
  createReservation,
  expireReservation,
  releaseReservation,
  sweepExpiredReservations,
} from '../../src/modules/reservations/reservations.service.js';
import { closeQueues } from '../../src/shared/queue/queues.js';
import {
  bookableShow,
  cleanupSeeded,
  customers,
  expire,
  outcome,
  seatState,
  silentLogger,
  sql,
  tag,
} from './helpers/reservationFixtures.js';

// Reconciliation then only settles captured payments from our own data (its part 2).
vi.mock('../../src/modules/payments/razorpay.gateway.js', async (importOriginal) => ({
  ...(await importOriginal()),
  isGatewayConfigured: () => false,
}));

beforeAll(async () => {
  await createMigrator(sequelize, silentLogger).up();
});

afterAll(async () => {
  await cleanupSeeded();
  await closeQueues();
  await closeDatabase();
});

const SEAT_PAISE = 20000; // bookableShow's price
/** A gateway-like id; the tag lets cleanupSeeded() find this run's webhooks. */
const gatewayId = (kind) => `${kind}_${tag}${randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** A payment for `seats` seats of the reservation, as payments/orders would have stored it. */
async function payment(reservationId, seats, { status = 'PENDING' } = {}) {
  const subtotal = seats * SEAT_PAISE;
  const fee = seats * env.CONVENIENCE_FEE_PAISE_PER_TICKET;
  const [row] = await sql(
    `INSERT INTO payments (reservation_id, status, gateway_order_id, gateway_payment_id,
                           subtotal_paise, fee_paise, amount_paise)
     VALUES (:reservationId, :status, :orderId, :gatewayPaymentId, :subtotal, :fee, :amount)
     RETURNING id, gateway_order_id AS "orderId", amount_paise AS "amountPaise"`,
    {
      reservationId,
      status,
      orderId: gatewayId('order'),
      gatewayPaymentId: status === 'SUCCEEDED' ? gatewayId('pay') : null,
      subtotal,
      fee,
      amount: subtotal + fee,
    },
  );
  return row;
}

/** A customer's hold on `seats` seats of a new show, with a payment. */
async function paidHold(userId, seats, paymentOptions) {
  const { showId, seatIds } = await bookableShow(seats);
  const { id: reservationId } = await createReservation({ userId, showId, seatIds });
  const paid = await payment(reservationId, seats, paymentOptions);
  return { userId, showId, seatIds, reservationId, payment: paid };
}

/** Stores `count` different webhooks reporting the same capture; returns their row ids. */
async function captureWebhooks({ orderId, amountPaise }, count = 1) {
  const entity = {
    id: gatewayId('pay'),
    order_id: orderId,
    status: 'captured',
    amount: amountPaise,
    currency: 'INR',
  };
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const event = i % 2 === 0 ? 'payment.captured' : 'order.paid';
    const [row] = await sql(
      `INSERT INTO webhook_events (event_id, event_id_source, event_type, payload)
       VALUES (:eventId, 'HEADER', :event, CAST(:payload AS jsonb)) RETURNING id`,
      {
        eventId: gatewayId('evt'),
        event,
        payload: JSON.stringify({ event, payload: { payment: { entity } } }),
      },
    );
    ids.push(row.id);
  }
  return ids;
}

/** Everything that must agree about one reservation. */
async function stateOf({ reservationId, showId }) {
  const [reservation] = await sql(`SELECT status FROM reservations WHERE id = :reservationId`, {
    reservationId,
  });
  const bookings = await sql(
    `SELECT b.id, b.status, b.subtotal_paise AS "subtotalPaise", b.fee_paise AS "feePaise",
            b.total_paise AS "totalPaise",
            (SELECT count(*)::int FROM booking_seats bs
             WHERE bs.booking_id = b.id AND bs.status = 'CONFIRMED') AS "seats"
     FROM bookings b WHERE b.reservation_id = :reservationId`,
    { reservationId },
  );
  const payments = await sql(
    `SELECT id, status, booking_id AS "bookingId" FROM payments
     WHERE reservation_id = :reservationId ORDER BY created_at, id`,
    { reservationId },
  );
  const refunds = await sql(
    `SELECT f.payment_id AS "paymentId", f.status, f.reason, f.amount_paise AS "amountPaise"
     FROM refunds f JOIN payments p ON p.id = f.payment_id
     WHERE p.reservation_id = :reservationId`,
    { reservationId },
  );
  // Not the holds' own events (S10-02): this is about what a confirmation or expiry writes.
  const events = await sql(
    `SELECT event_type AS "type" FROM outbox_events
     WHERE payload ->> 'reservationId' = :reservationId
        OR (aggregate_type = 'show' AND aggregate_id = :showId AND event_type <> 'seat:reserved')
     ORDER BY event_type`,
    { reservationId, showId },
  );
  return {
    reservation: reservation.status,
    bookings,
    payments,
    refunds,
    events: events.map((event) => event.type),
    seats: [...(await seatState(showId)).values()],
  };
}

/** Paid, booked, not refunded: every table agrees. */
function expectBooked(state, held) {
  const seats = held.seatIds.length;
  expect(state.reservation).toBe('CONFIRMED');
  expect(state.bookings).toEqual([
    {
      id: expect.any(String),
      status: 'CONFIRMED',
      subtotalPaise: seats * SEAT_PAISE,
      feePaise: seats * env.CONVENIENCE_FEE_PAISE_PER_TICKET,
      totalPaise: held.payment.amountPaise,
      seats,
    },
  ]);
  expect(state.payments).toEqual([
    { id: held.payment.id, status: 'SUCCEEDED', bookingId: state.bookings[0].id },
  ]);
  expect(state.refunds).toEqual([]);
  expect(state.events).toEqual(['booking:confirmed', 'seat:booked']);
  for (const seat of state.seats) {
    expect(seat).toMatchObject({ status: 'BOOKED', reservationId: held.reservationId });
  }
}

/** The hold ended first: the payment is kept, refunded in full once, and books nothing. */
function expectLateRefund(state, held, reservationStatus = 'EXPIRED') {
  expect(state.reservation).toBe(reservationStatus);
  expect(state.bookings).toEqual([]);
  expect(state.payments).toEqual([{ id: held.payment.id, status: 'SUCCEEDED', bookingId: null }]);
  expect(state.refunds).toEqual([
    {
      paymentId: held.payment.id,
      status: 'PENDING',
      reason: 'LATE_PAYMENT',
      amountPaise: held.payment.amountPaise,
    },
  ]);
  expect(state.events).toContain('refund:initiated');
  expect(state.events).not.toContain('booking:confirmed');
}

const expectAllFulfilled = (results) =>
  expect(results.filter((r) => r.status === 'rejected').map((r) => r.reason)).toEqual([]);

/** Resolves once `count` more transactions wait for a lock (nothing else uses this database). */
async function waitForLockWaiters(count) {
  await vi.waitFor(
    async () => {
      const [row] = await sql(
        `SELECT count(*)::int AS "n" FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      expect(row.n).toBe(count);
    },
    { timeout: 1500, interval: 10 },
  );
}

/** Holds the reservation row lock while `queue` runs, so its racers line up in a known order. */
async function whileRowLocked(reservationId, queue) {
  return sequelize.transaction(async (transaction) => {
    await sequelize.query(`SELECT 1 FROM reservations WHERE id = :reservationId FOR UPDATE`, {
      replacements: { reservationId },
      transaction,
    });
    return { racers: await queue() }; // wrapped: awaiting the racers here would deadlock
  });
}

describe('confirm vs expire (12.3.6)', () => {
  it('capture racing expiry jobs and the sweeper around expires_at → booked or refunded, never both', async () => {
    const aheadMs = 100;
    // First and last rounds are clear of the boundary, so both results occur; the rest crowd it.
    const waits = [0, 0, ...Array.from({ length: 20 }, (_, i) => 88 + i), 150, 150];
    const users = await customers(waits.length);
    const results = [];

    for (const [round, waitMs] of waits.entries()) {
      const held = await paidHold(users[round], 2);
      const [webhookId] = await captureWebhooks(held.payment);
      await sql(
        `UPDATE reservations SET expires_at = now() + make_interval(secs => :seconds)
         WHERE id = :id RETURNING id`,
        { id: held.reservationId, seconds: aheadMs / 1000 },
      );
      await sleep(waitMs);

      const racers = [
        () => processWebhookEvent(webhookId),
        () => expireReservation(held.reservationId),
        () => expireReservation(held.reservationId),
        () => sweepExpiredReservations(),
      ];
      if (round % 2 === 1) racers.reverse();
      expectAllFulfilled(await Promise.allSettled(racers.map((race) => race())));
      // The refund path leaves an unmarked hold to the expiry job; it may have been early.
      await sleep(Math.max(0, aheadMs - waitMs) + 5);
      await expireReservation(held.reservationId);

      const state = await stateOf(held);
      if (state.bookings.length > 0) {
        expectBooked(state, held);
        results.push('booked');
      } else {
        expectLateRefund(state, held);
        for (const seat of state.seats) {
          expect(seat).toMatchObject({ status: 'AVAILABLE', reservationId: null });
        }
        results.push('refunded');
      }
    }
    expect(new Set(results)).toEqual(new Set(['booked', 'refunded']));
  });

  it('confirmation first in line for the row lock → booked; the expiry job behind it changes nothing', async () => {
    const [userId] = await customers(1);
    const held = await paidHold(userId, 2);
    const [webhookId] = await captureWebhooks(held.payment);
    await sql(
      `UPDATE reservations SET expires_at = now() + interval '400 milliseconds'
       WHERE id = :id RETURNING id`,
      { id: held.reservationId },
    );

    const { racers } = await whileRowLocked(held.reservationId, async () => {
      const confirm = processWebhookEvent(webhookId); // starts before expires_at
      await waitForLockWaiters(1);
      await sleep(450);
      const expiry = expireReservation(held.reservationId); // starts after it
      await waitForLockWaiters(2);
      return [confirm, expiry];
    });
    const [confirm, expiry] = await Promise.all(racers);

    expect(confirm.booking.outcome).toBe('CONFIRMED');
    expect(expiry).toEqual({ outcome: 'NOT_ACTIVE', status: 'CONFIRMED' });
    expectBooked(await stateOf(held), held);
  });

  it('expiry job first in line → expired and refunded; the confirmation behind it books nothing', async () => {
    const [userId] = await customers(1);
    const held = await paidHold(userId, 2);
    const [webhookId] = await captureWebhooks(held.payment);
    await expire(held.reservationId);

    const { racers } = await whileRowLocked(held.reservationId, async () => {
      const expiry = expireReservation(held.reservationId);
      await waitForLockWaiters(1);
      const confirm = processWebhookEvent(webhookId);
      await waitForLockWaiters(2);
      return [expiry, confirm];
    });
    const [expiry, confirm] = await Promise.all(racers);

    expect(expiry).toEqual({ outcome: 'EXPIRED', seatsReleased: 2 });
    expect(confirm.booking.outcome).toBe('RESERVATION_ENDED');
    expectLateRefund(await stateOf(held), held);
  });

  it('capture racing the customer’s own cancel → booked, or cancelled and refunded', async () => {
    const users = await customers(20);
    for (const [round, userId] of users.entries()) {
      const held = await paidHold(userId, 2);
      const [webhookId] = await captureWebhooks(held.payment);
      const racers = [
        () => processWebhookEvent(webhookId),
        () => releaseReservation({ userId, reservationId: held.reservationId }),
      ];
      if (round % 2 === 1) racers.reverse();
      const results = await Promise.allSettled(racers.map((race) => race()));

      const state = await stateOf(held);
      if (state.bookings.length > 0) {
        expectBooked(state, held);
        // The cancel lost: a confirmed reservation is refused, nothing is released.
        expect(outcome(results, ['RESERVATION_STATE_CONFLICT'])).toMatchObject({
          refused: [expect.anything()],
          unexpected: [],
        });
      } else {
        expectAllFulfilled(results);
        expectLateRefund(state, held, 'CANCELLED');
      }
    }
  });
});

describe('duplicate confirmation (12.4.4)', () => {
  it('webhooks, confirm jobs and reconciliation at once, then again → one booking', async () => {
    const [userId] = await customers(1);
    const held = await paidHold(userId, 3, { status: 'SUCCEEDED' });
    const webhookIds = await captureWebhooks(held.payment, 6);
    // Old enough for reconciliation to pick up.
    await sql(
      `UPDATE payments SET updated_at = now() - interval '1 hour' WHERE id = :id RETURNING id`,
      { id: held.payment.id },
    );
    const everyTrigger = () => [
      ...webhookIds.map((id) => processWebhookEvent(id)),
      ...webhookIds.map((id) => processWebhookEvent(id)), // the same webhook in two jobs
      ...Array.from({ length: 6 }, () => confirmPaidPayment(held.payment.id)),
      reconcilePayments(),
      reconcilePayments(),
    ];

    expectAllFulfilled(await Promise.allSettled(everyTrigger()));
    const state = await stateOf(held);
    expectBooked(state, held);

    expectAllFulfilled(await Promise.allSettled(everyTrigger()));
    expect(await confirmPaidPayment(held.payment.id)).toEqual({ outcome: 'NOTHING_TO_DO' });
    expect(await stateOf(held)).toEqual(state);
  });

  it('two captured payments of one reservation at once → one booking, the other refunded', async () => {
    const users = await customers(10);
    for (const userId of users) {
      const held = await paidHold(userId, 2, { status: 'FAILED' });
      const second = await payment(held.reservationId, 2);
      const webhookIds = [
        ...(await captureWebhooks(held.payment, 2)),
        ...(await captureWebhooks(second, 2)),
      ];

      expectAllFulfilled(await Promise.allSettled(webhookIds.map((id) => processWebhookEvent(id))));

      const state = await stateOf(held);
      expect(state.reservation).toBe('CONFIRMED');
      expect(state.bookings).toHaveLength(1);
      const winner = state.payments.find((p) => p.bookingId === state.bookings[0].id);
      const loser = state.payments.find((p) => p.id !== winner.id);
      expect(loser).toMatchObject({ status: 'SUCCEEDED', bookingId: null });
      expect(state.refunds).toEqual([
        expect.objectContaining({
          paymentId: loser.id,
          status: 'PENDING',
          reason: 'DUPLICATE_PAYMENT',
        }),
      ]);
    }
  });
});

describe('no seat is sold twice', () => {
  it('late capture racing the new owner’s hold and booking → the new owner keeps the seats (D5)', async () => {
    const users = await customers(20);
    for (let round = 0; round < 10; round += 1) {
      const [late, owner] = users.slice(round * 2, round * 2 + 2);
      const held = await paidHold(late, 2);
      const lateWebhooks = await captureWebhooks(held.payment, 3);
      await expire(held.reservationId); // no job has marked it yet

      const [taken, ...first] = await Promise.allSettled([
        createReservation({ userId: owner, showId: held.showId, seatIds: held.seatIds }),
        processWebhookEvent(lateWebhooks[0]),
      ]);
      expectAllFulfilled([taken, ...first]);
      const reservationId = taken.value.id;
      const paid = await payment(reservationId, 2);
      const [webhookId] = await captureWebhooks(paid);
      expectAllFulfilled(
        await Promise.allSettled([
          processWebhookEvent(lateWebhooks[1]),
          processWebhookEvent(webhookId),
          processWebhookEvent(lateWebhooks[2]),
          sweepExpiredReservations(),
        ]),
      );

      // Marked by the sweeper, or by this job if the sweeper skipped the locked row.
      await expireReservation(held.reservationId);
      const lateState = await stateOf(held);
      expect(lateState.reservation).toBe('EXPIRED');
      expect(lateState.bookings).toEqual([]);
      expect(lateState.refunds).toEqual([
        expect.objectContaining({ reason: 'LATE_PAYMENT', amountPaise: held.payment.amountPaise }),
      ]);
      const ownerHold = { ...held, reservationId, payment: paid };
      expectBooked(await stateOf(ownerHold), ownerHold);
    }
  });

  it('20 customers trying the seats while they are being booked → all refused', async () => {
    const [buyer, ...others] = await customers(21);
    const held = await paidHold(buyer, 3);
    const [webhookId] = await captureWebhooks(held.payment);

    const [confirmed, ...results] = await Promise.allSettled([
      processWebhookEvent(webhookId),
      ...others.map((userId, i) =>
        createReservation({
          userId,
          showId: held.showId,
          seatIds: i % 2 === 0 ? held.seatIds : [...held.seatIds].reverse(),
        }),
      ),
    ]);

    expectAllFulfilled([confirmed]);
    const { won, refused, unexpected } = outcome(results);
    expect(unexpected).toEqual([]); // no deadlock, no RESOURCE_BUSY
    expect(won).toEqual([]);
    expect(refused).toHaveLength(20);
    expectBooked(await stateOf(held), held);
  });

  it('seat already booked but wrongly shown as held → the index refuses it, everything rolls back (R2)', async () => {
    const [buyer, other] = await customers(2);
    const { showId, seatIds } = await bookableShow(2);
    const [sold, free] = seatIds;
    const first = await createReservation({ userId: buyer, showId, seatIds: [sold] });
    const firstPayment = await payment(first.id, 1, { status: 'SUCCEEDED' });
    expect((await confirmPaidPayment(firstPayment.id)).outcome).toBe('CONFIRMED');

    // Simulates a bug that got past the row locks: show_seats and the second hold both claim the
    // sold seat for the other customer. Only the partial unique index is left to stop it.
    const second = await createReservation({ userId: other, showId, seatIds: [free] });
    await sql(
      `INSERT INTO reservation_seats (reservation_id, show_seat_id, show_id, price_paise)
       SELECT :reservationId, id, show_id, price_paise FROM show_seats
       WHERE show_id = :showId AND seat_id = :sold RETURNING show_seat_id`,
      { reservationId: second.id, showId, sold },
    );
    await sql(
      `UPDATE show_seats SET status = 'RESERVED', reservation_id = :reservationId
       WHERE show_id = :showId AND seat_id = :sold RETURNING id`,
      { reservationId: second.id, showId, sold },
    );
    const secondPayment = await payment(second.id, 2, { status: 'SUCCEEDED' });

    await expect(confirmPaidPayment(secondPayment.id)).rejects.toMatchObject({
      original: { code: '23505', constraint: 'booking_seats_one_confirmed_per_show_seat_uq' },
    });

    const confirmedLines = await sql(
      `SELECT b.reservation_id AS "reservationId" FROM booking_seats bs
       JOIN bookings b ON b.id = bs.booking_id
       WHERE bs.show_id = :showId AND bs.status = 'CONFIRMED'`,
      { showId },
    );
    expect(confirmedLines).toEqual([{ reservationId: first.id }]);
    const state = await stateOf({ reservationId: second.id, showId });
    expect(state.reservation).toBe('ACTIVE');
    expect(state.bookings).toEqual([]);
    expect(state.payments).toEqual([
      { id: secondPayment.id, status: 'SUCCEEDED', bookingId: null },
    ]);
    expect(state.events).toEqual(['seat:booked']); // the first booking's only
  });
});
