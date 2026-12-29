// Refund tests (S9-07; spec 12.4.11, 12.4.12, 12.4.15, 12.5.2, 12.6.4, 12.6.7; CLAUDE.md §4.7, §4.9).
// Real PostgreSQL and Redis, the real Razorpay SDK against a local HTTP server that plays
// Razorpay. The worker is not started: its functions are called directly, and "later" is a
// refund whose next attempt or check is moved to now.
// Run it after any change to payments, bookings or refunds.
import { createHmac, randomUUID } from 'node:crypto';
import http from 'node:http';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { env } from '../../src/config/env.js';
import { logger } from '../../src/config/logger.js';
import { closeRedis, connectRedis } from '../../src/config/redis.js';
import { createMigrator } from '../../src/database/migrator.js';
import { signAccessToken } from '../../src/modules/auth/accessToken.js';
import { confirmPaidPayment } from '../../src/modules/payments/payments.service.js';
import { processWebhookEvent } from '../../src/modules/payments/payments.webhooks.js';
import { processDueRefunds } from '../../src/modules/refunds/refunds.processor.js';
import { reconcileRefunds } from '../../src/modules/refunds/refunds.reconciliation.js';
import { createReservation } from '../../src/modules/reservations/reservations.service.js';
import { closeQueues } from '../../src/shared/queue/queues.js';
import {
  bookableShow,
  capturedPayment,
  cleanupSeeded,
  customers,
  silentLogger,
  sql,
  tag,
} from './helpers/reservationFixtures.js';

const razorpay = vi.hoisted(() => ({ baseURL: '' }));
vi.mock('razorpay', async (importOriginal) => {
  const { default: Razorpay } = await importOriginal();
  return {
    default: class extends Razorpay {
      constructor(options) {
        super(options);
        this.api.rq.defaults.baseURL = razorpay.baseURL;
      }
    },
  };
});

const API = '/api/v1';
let app;
let server;
let errorLog;
let gatewayRefunds; // what "Razorpay" has stored
let sent; // POST bodies it received
let lookups; // GETs it received
let onSend; // (refund, response) => { status, body }: how it answers a POST; may store the refund

/** Stores the refund like Razorpay does and answers with it. */
function accept(status = 'processed') {
  return (refund) => {
    const stored = { ...refund, status };
    gatewayRefunds.push(stored);
    return { status: 200, body: stored };
  };
}
const refuse = () => ({
  status: 400,
  body: { error: { code: 'BAD_REQUEST_ERROR', description: 'invalid request sent' } },
});
const down = () => ({ status: 503, body: {} });

async function playRazorpay(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const paymentId = /payments\/([^/]+)\/refund/.exec(req.url)?.[1];
  let answer;
  if (req.method === 'POST') {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    sent.push({ paymentId, ...body });
    answer = onSend({
      id: `rfnd_${randomUUID().slice(0, 12)}`,
      entity: 'refund',
      payment_id: paymentId,
      amount: Number(body.amount),
      currency: 'INR',
      receipt: body.receipt,
    });
  } else {
    lookups.push(paymentId);
    const items = gatewayRefunds.filter((refund) => refund.payment_id === paymentId);
    answer =
      onSend === down
        ? down()
        : { status: 200, body: { entity: 'collection', count: items.length, items } };
  }
  res.writeHead(answer.status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(answer.body));
}

beforeAll(async () => {
  server = http.createServer(playRazorpay);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  razorpay.baseURL = `http://127.0.0.1:${server.address().port}`;
  await createMigrator(sequelize, silentLogger).up();
  await connectRedis(silentLogger);
  app = createApp({ logger, corsOrigins: ['http://localhost:5173'], readinessChecks: {} });
});

beforeEach(() => {
  gatewayRefunds = [];
  sent = [];
  lookups = [];
  onSend = accept();
  errorLog = vi.spyOn(logger, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  errorLog.mockRestore();
  await cleanupSeeded(); // also: no test sees another's due refunds
});

afterAll(async () => {
  await closeQueues();
  await closeRedis();
  await closeDatabase();
  await new Promise((resolve) => server.close(resolve));
});

const alerts = () =>
  errorLog.mock.calls.filter(([fields]) => fields?.alert === 'REFUND_NEEDS_ATTENTION').length;

const as = (userId, role = 'CUSTOMER') =>
  `Bearer ${signAccessToken({ id: userId, role }).accessToken}`;

/** A paid, confirmed booking of two seats. */
async function booking() {
  const [userId] = await customers(1);
  const { showId, seatIds } = await bookableShow(2);
  const { id: reservationId } = await createReservation({ userId, showId, seatIds });
  const payment = await capturedPayment(reservationId, 2);
  const { bookingId } = await confirmPaidPayment(payment.id);
  return { userId, showId, bookingId, payment };
}

const cancel = ({ userId, bookingId }, key = randomUUID()) =>
  request(app)
    .post(`${API}/bookings/${bookingId}/cancel`)
    .set('Authorization', as(userId))
    .set('Idempotency-Key', key);

const readRefunds = ({ userId, bookingId }, role) =>
  request(app).get(`${API}/bookings/${bookingId}/refunds`).set('Authorization', as(userId, role));

/** A booking its customer has cancelled: its refund is PENDING and due. */
async function cancelledBooking() {
  const booked = await booking();
  expect((await cancel(booked)).status).toBe(200);
  const [refund] = await sql(`SELECT id FROM refunds WHERE payment_id = :id`, {
    id: booked.payment.id,
  });
  return { ...booked, refundId: refund.id };
}

async function refundRow({ refundId }) {
  const [row] = await sql(
    `SELECT status, attempts, gateway_refund_id AS "gatewayRefundId",
            round(EXTRACT(EPOCH FROM next_attempt_at - now()))::int AS "nextAttemptIn",
            round(EXTRACT(EPOCH FROM next_reconcile_at - now()))::int AS "nextCheckIn"
     FROM refunds WHERE id = :refundId`,
    { refundId },
  );
  return row;
}

/** Time passes: the refund's next attempt and next check are due. */
async function wait({ refundId }) {
  await sql(
    `UPDATE refunds SET next_attempt_at = now(), next_reconcile_at = now()
     WHERE id = :refundId RETURNING id`,
    { refundId },
  );
}

async function completedEvents({ refundId }) {
  const rows = await sql(
    `SELECT id FROM outbox_events
     WHERE aggregate_id = :refundId AND event_type = 'refund:completed'`,
    { refundId },
  );
  return rows.length;
}

/** Razorpay's side of a refund of ours, for webhooks. */
const entityOf = ({ refundId, payment }, fields = {}) => ({
  id: `rfnd_${refundId.slice(0, 12)}`,
  entity: 'refund',
  payment_id: payment.gatewayPaymentId,
  amount: payment.subtotalPaise,
  currency: 'INR',
  receipt: refundId,
  status: 'processed',
  ...fields,
});

/** Delivers a signed webhook over HTTP; returns its stored row id (not processed yet). */
async function deliver(event, entity, eventId = `evt_${randomUUID()}`) {
  const body = JSON.stringify({ event, tag, payload: { refund: { entity } } });
  const signature = createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
  const response = await request(app)
    .post(`${API}/webhooks/razorpay`)
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', signature)
    .set('X-Razorpay-Event-Id', eventId)
    .send(body);
  expect(response.status).toBe(200);
  const [row] = await sql(`SELECT id FROM webhook_events WHERE event_id = :eventId`, { eventId });
  return row.id;
}

describe('refund worker', () => {
  it('sends the ticket price of a cancelled booking once, with our refund id as receipt', async () => {
    const cancelled = await cancelledBooking();
    await processDueRefunds();
    await wait(cancelled);
    await processDueRefunds();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      paymentId: cancelled.payment.gatewayPaymentId,
      receipt: cancelled.refundId,
    });
    expect(Number(sent[0].amount)).toBe(cancelled.payment.subtotalPaise); // the fee is kept (D8)
    expect(await refundRow(cancelled)).toMatchObject({
      status: 'SUCCEEDED',
      gatewayRefundId: gatewayRefunds[0].id,
    });
    expect(await completedEvents(cancelled)).toBe(1);
    expect(alerts()).toBe(0);
  });

  it('retries a refused refund with growing waits, then hands it to a person and stops', async () => {
    const cancelled = await cancelledBooking();
    onSend = refuse;
    const base = env.REFUND_BACKOFF_MS / 1000;
    for (let attempt = 1; attempt < env.REFUND_MAX_ATTEMPTS; attempt += 1) {
      await processDueRefunds();
      const row = await refundRow(cancelled);
      expect(row).toMatchObject({ status: 'FAILED', attempts: attempt });
      const expected = Math.min(base * 2 ** (attempt - 1), 6 * 3600);
      expect(Math.abs(row.nextAttemptIn - expected)).toBeLessThanOrEqual(5);
      await wait(cancelled);
    }
    expect(alerts()).toBe(0);

    await processDueRefunds();
    expect(await refundRow(cancelled)).toMatchObject({
      status: 'REQUIRES_RECONCILIATION',
      attempts: env.REFUND_MAX_ATTEMPTS,
    });
    expect(alerts()).toBe(1);

    await wait(cancelled);
    await processDueRefunds();
    expect(sent).toHaveLength(env.REFUND_MAX_ATTEMPTS);
    expect(alerts()).toBe(1);
  });

  it('succeeds on a later attempt after a refusal', async () => {
    const cancelled = await cancelledBooking();
    onSend = refuse;
    await processDueRefunds();
    onSend = accept();
    await wait(cancelled);
    await processDueRefunds();
    expect(await refundRow(cancelled)).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
    expect(alerts()).toBe(0);
  });

  it('finds the refund instead of sending it again when the answer was lost', async () => {
    const cancelled = await cancelledBooking();
    onSend = (refund) => {
      accept()(refund); // the money moved…
      return { status: 502, body: {} }; // …but we never heard
    };
    await processDueRefunds();
    expect(await refundRow(cancelled)).toMatchObject({
      status: 'PROCESSING',
      gatewayRefundId: null,
    });

    await wait(cancelled);
    await processDueRefunds();
    expect(await refundRow(cancelled)).toMatchObject({ status: 'SUCCEEDED' });
    expect(sent).toHaveLength(1);
    expect(gatewayRefunds).toHaveLength(1);
  });

  it('stops the run while Razorpay is down, so the other refunds keep their attempts', async () => {
    const refunds = [await cancelledBooking(), await cancelledBooking()];
    onSend = down;
    await processDueRefunds();
    expect(sent).toHaveLength(1);
    const rows = await Promise.all(refunds.map(refundRow));
    expect(rows.map((row) => row.attempts).sort()).toEqual([0, 1]);
    expect(rows.map((row) => row.status)).not.toContain('FAILED');
  });

  it('sends every refund exactly once with several workers at the same time', async () => {
    const refunds = [];
    for (let i = 0; i < 6; i += 1) refunds.push(await cancelledBooking());
    await Promise.all(Array.from({ length: 5 }, () => processDueRefunds()));
    expect(sent.map((body) => body.receipt).sort()).toEqual(
      refunds.map((refund) => refund.refundId).sort(),
    );
    for (const refund of refunds) {
      expect(await refundRow(refund)).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
      expect(await completedEvents(refund)).toBe(1);
    }
  });
});

describe('refund webhooks and reconciliation', () => {
  it('completes a refund once whatever the order and number of webhooks', async () => {
    const cancelled = await cancelledBooking();
    onSend = accept('pending');
    await processDueRefunds();
    const id = gatewayRefunds[0].id;
    expect(await refundRow(cancelled)).toMatchObject({
      status: 'PROCESSING',
      gatewayRefundId: id,
    });

    const eventId = `evt_${randomUUID()}`;
    const processed = entityOf(cancelled, { id });
    const first = await deliver('refund.processed', processed, eventId);
    expect(await deliver('refund.processed', processed, eventId)).toBe(first);
    const others = [
      await deliver('refund.created', entityOf(cancelled, { id, status: 'pending' })),
      await deliver('refund.processed', processed),
    ];
    await Promise.all([first, first, first, ...others].map((row) => processWebhookEvent(row)));
    await processWebhookEvent(
      await deliver('refund.failed', entityOf(cancelled, { id, status: 'failed' })),
    );

    expect(await refundRow(cancelled)).toMatchObject({ status: 'SUCCEEDED' });
    expect(await completedEvents(cancelled)).toBe(1);
    expect(alerts()).toBe(0);
  });

  it('never completes a refund for another amount, and ignores refunds that are not ours', async () => {
    const cancelled = await cancelledBooking();
    onSend = accept('pending');
    await processDueRefunds();
    const { id } = gatewayRefunds[0];
    const foreign = entityOf(cancelled, { id: 'rfnd_byhand', receipt: null });
    expect(await processWebhookEvent(await deliver('refund.processed', foreign))).toMatchObject({
      outcome: 'IGNORED',
    });
    expect(await refundRow(cancelled)).toMatchObject({ status: 'PROCESSING' });

    const wrong = entityOf(cancelled, { id, amount: 100 });
    await processWebhookEvent(await deliver('refund.processed', wrong));
    expect(await refundRow(cancelled)).toMatchObject({ status: 'REQUIRES_RECONCILIATION' });
    expect(alerts()).toBe(1);
  });

  it('asks Razorpay about a pending refund, less and less often, until it is done', async () => {
    const cancelled = await cancelledBooking();
    onSend = accept('pending');
    await processDueRefunds();
    await reconcileRefunds();
    expect(lookups).toHaveLength(0); // too early to ask

    const after = env.REFUND_RECONCILE_AFTER_MS / 1000;
    for (const expected of [after, after * 2]) {
      await wait(cancelled);
      await reconcileRefunds();
      const row = await refundRow(cancelled);
      expect(row.status).toBe('PROCESSING');
      expect(Math.abs(row.nextCheckIn - expected)).toBeLessThanOrEqual(5);
    }

    gatewayRefunds[0].status = 'processed';
    await wait(cancelled);
    await reconcileRefunds();
    expect(await refundRow(cancelled)).toMatchObject({ status: 'SUCCEEDED' });
    expect(await completedEvents(cancelled)).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it('hands a refund Razorpay reports as failed to a person and never sends a second one', async () => {
    const cancelled = await cancelledBooking();
    onSend = accept('pending');
    await processDueRefunds();
    gatewayRefunds[0].status = 'failed';
    for (let i = 0; i < 2; i += 1) {
      await wait(cancelled);
      await reconcileRefunds();
      await processDueRefunds();
    }
    expect(await refundRow(cancelled)).toMatchObject({ status: 'REQUIRES_RECONCILIATION' });
    expect(sent).toHaveLength(1);
    expect(alerts()).toBe(1);
  });
});

describe('GET /bookings/:id/refunds', () => {
  const steps = (response) => response.body.data.refunds[0].timeline.map((entry) => entry.step);

  it('is empty before the cancellation, then follows the refund without internal details', async () => {
    const booked = await booking();
    const before = await readRefunds(booked);
    expect(before.status).toBe(200);
    expect(before.body.data.refunds).toEqual([]);

    await cancel(booked);
    expect(steps(await readRefunds(booked))).toEqual(['REQUESTED']);

    const [{ id: refundId }] = await sql(`SELECT id FROM refunds WHERE payment_id = :id`, {
      id: booked.payment.id,
    });
    onSend = refuse;
    for (let i = 0; i < 2; i += 1) {
      await processDueRefunds();
      await wait({ refundId });
    }
    const delayed = await readRefunds(booked);
    expect(delayed.body.data.refunds[0].status).toBe('FAILED');
    expect(steps(delayed)).toEqual(['REQUESTED', 'PROCESSING', 'DELAYED']);

    onSend = accept();
    await processDueRefunds();
    const done = await readRefunds(booked);
    expect(done.body.data.refunds).toEqual([
      {
        id: refundId,
        status: 'SUCCEEDED',
        reason: 'BOOKING_CANCELLED',
        amountPaise: booked.payment.subtotalPaise,
        currency: 'INR',
        timeline: ['REQUESTED', 'PROCESSING', 'DELAYED', 'COMPLETED'].map((step) => ({
          step,
          at: expect.any(String),
        })),
      },
    ]);
    const times = done.body.data.refunds[0].timeline.map((entry) => entry.at);
    expect([...times].sort()).toEqual(times);
  });

  it('shows a booking only to its owner', async () => {
    const booked = await cancelledBooking();
    const [stranger] = await customers(1);
    const other = await readRefunds({ ...booked, userId: stranger });
    expect(other.status).toBe(404);
    expect(other.body.error.code).toBe('BOOKING_NOT_FOUND');
    expect((await readRefunds({ ...booked, bookingId: randomUUID() })).status).toBe(404);
    expect((await readRefunds({ ...booked, bookingId: 'x' })).status).toBe(400);
    expect((await readRefunds(booked, 'ADMIN')).status).toBe(403);
    const anonymous = await request(app).get(`${API}/bookings/${booked.bookingId}/refunds`);
    expect(anonymous.status).toBe(401);
  });
});

describe('customer cancellation', () => {
  it('cancels once and refunds once, however often it is requested', async () => {
    const booked = await booking();
    const key = randomUUID();
    const first = await cancel(booked, key);
    expect(first.status).toBe(200);
    expect(first.body.data.booking.status).toBe('CANCELLED');
    const replay = await cancel(booked, key);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    const again = await Promise.all([cancel(booked), cancel(booked), cancel(booked)]);
    expect(again.map((response) => response.status)).toEqual([200, 200, 200]);
    const refunds = await sql(`SELECT amount_paise AS amount FROM refunds WHERE payment_id = :id`, {
      id: booked.payment.id,
    });
    expect(refunds).toEqual([{ amount: booked.payment.subtotalPaise }]);
  });
});
