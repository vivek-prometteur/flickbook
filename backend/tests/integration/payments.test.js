// Payment tests (S7-08; CLAUDE.md §4.7, §6; spec 12.4.3–12.4.5, 12.4.10, 12.4.14, 12.4.15). Real
// PostgreSQL and Redis, real HTTP through the app and real HMAC signatures. Only the two calls
// that leave the machine (create order, fetch payment) are stubbed. The worker is not started:
// webhooks are processed by calling the job's function, so each test controls order and overlap.
// Run it after any change to payments, reservations, bookings or refunds.
import { createHmac, randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { env } from '../../src/config/env.js';
import { logger, redactPaths } from '../../src/config/logger.js';
import { closeRedis, connectRedis } from '../../src/config/redis.js';
import { createMigrator } from '../../src/database/migrator.js';
import { signAccessToken } from '../../src/modules/auth/accessToken.js';
import {
  processWebhookEvent,
  redriveWebhookEvents,
} from '../../src/modules/payments/payments.webhooks.js';
import * as gateway from '../../src/modules/payments/razorpay.gateway.js';
import { createReservation } from '../../src/modules/reservations/reservations.service.js';
import { closeQueues, getQueue, QueueNames, webhookJobId } from '../../src/shared/queue/queues.js';
import {
  bookableShow,
  cleanupSeeded,
  customers,
  silentLogger,
  sql,
  tag,
} from './helpers/reservationFixtures.js';

vi.mock('../../src/modules/payments/razorpay.gateway.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createOrder: vi.fn(),
  fetchPayment: vi.fn(),
}));

const API = '/api/v1';
const CUSTOMER_EMAIL = 'payer-pii@example.com'; // in webhook payloads; must never be logged
const logLines = [];
let app;
let errorLog;

beforeAll(async () => {
  await createMigrator(sequelize, silentLogger).up();
  await connectRedis(silentLogger);
  const stream = new Writable({
    write(chunk, encoding, done) {
      logLines.push(chunk.toString());
      done();
    },
  });
  app = createApp({
    logger: pino({ level: 'trace', redact: { paths: redactPaths } }, stream),
    corsOrigins: ['http://localhost:5173'],
    readinessChecks: {},
  });
});

beforeEach(() => {
  errorLog = vi.spyOn(logger, 'error');
  gateway.fetchPayment.mockReset();
  gateway.createOrder.mockReset();
  gateway.createOrder.mockImplementation(async ({ amountPaise, currency }) => ({
    orderId: id('order'),
    amountPaise,
    currency,
    status: 'created',
  }));
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await cleanupSeeded();
  await closeQueues();
  await closeRedis();
  await closeDatabase();
});

/** A gateway-like id; the tag lets cleanupSeeded() find the webhooks of this run. */
const id = (kind) => `${kind}_${tag}${randomUUID().replaceAll('-', '').slice(0, 12)}`;
const hmac = (secret, data) => createHmac('sha256', secret).update(data).digest('hex');
const mismatchAlerts = () =>
  errorLog.mock.calls.map(([fields]) => fields).filter((f) => f?.alert === 'PAYMENT_MISMATCH');

async function hold() {
  const { showId, seatIds } = await bookableShow(2);
  const [userId] = await customers(1);
  const { id: reservationId } = await createReservation({ userId, showId, seatIds });
  return { userId, reservationId };
}

function as(userId, req) {
  const { accessToken } = signAccessToken({ id: userId, role: 'CUSTOMER' });
  return req.set('Authorization', `Bearer ${accessToken}`);
}

const postOrder = ({ userId, reservationId }) =>
  as(userId, request(app).post(`${API}/payments/orders`)).send({ reservationId });

/** A hold with a PENDING payment: { userId, reservationId, payment }. */
async function pendingPayment() {
  const held = await hold();
  const res = await postOrder(held);
  expect(res.status).toBe(201);
  return { ...held, payment: res.body.data.payment };
}

/** Razorpay's payment entity for our payment; captured in full unless overridden. */
const entityOf = (payment, overrides = {}) => ({
  id: id('pay'),
  order_id: payment.gatewayOrderId,
  status: 'captured',
  amount: payment.amountPaise,
  currency: payment.currency,
  email: CUSTOMER_EMAIL,
  ...overrides,
});

const bodyOf = (event, entity) => JSON.stringify({ event, payload: { payment: { entity } } });

/** Posts a webhook as Razorpay does. `signature` / `eventId` null = header not sent. */
function postWebhook(
  body,
  { signature = hmac(env.RAZORPAY_WEBHOOK_SECRET, body), eventId = id('evt') } = {},
) {
  const req = request(app).post(`${API}/webhooks/razorpay`).set('Content-Type', 'application/json');
  if (signature !== null) req.set('X-Razorpay-Signature', signature);
  if (eventId !== null) req.set('X-Razorpay-Event-Id', eventId);
  return req.send(body);
}

const webhooksOfOrder = (orderId) =>
  sql(
    `SELECT id, status, event_id_source AS "eventIdSource" FROM webhook_events
     WHERE payload #>> '{payload,payment,entity,order_id}' = :orderId ORDER BY created_at`,
    { orderId },
  );

/** Receives one webhook over HTTP and processes it, like the worker would. */
async function deliver(event, entity) {
  const eventId = id('evt');
  const res = await postWebhook(bodyOf(event, entity), { eventId });
  expect(res.status).toBe(200);
  const [row] = await sql(`SELECT id FROM webhook_events WHERE event_id = :eventId`, { eventId });
  return processWebhookEvent(row.id);
}

function postVerify({ userId, payment }, entity, overrides = {}) {
  gateway.fetchPayment.mockResolvedValue(gateway.mapPaymentEntity(entity));
  return as(userId, request(app).post(`${API}/payments/verify`)).send({
    paymentId: payment.id,
    razorpayOrderId: payment.gatewayOrderId,
    razorpayPaymentId: entity.id,
    razorpaySignature: hmac(env.RAZORPAY_KEY_SECRET, `${payment.gatewayOrderId}|${entity.id}`),
    ...overrides,
  });
}

async function stored(paymentId) {
  const [row] = await sql(
    `SELECT status, gateway_payment_id AS "gatewayPaymentId" FROM payments WHERE id = :paymentId`,
    { paymentId },
  );
  return row;
}

/** Status changes in the payment's history, e.g. ['null→CREATED', 'CREATED→PENDING']. */
async function transitions(paymentId) {
  const rows = await sql(
    `SELECT from_status AS "from", to_status AS "to" FROM payment_events
     WHERE payment_id = :paymentId AND to_status IS NOT NULL ORDER BY created_at`,
    { paymentId },
  );
  return rows.map(({ from, to }) => `${from}→${to}`);
}

const opened = ['null→CREATED', 'CREATED→PENDING'];

async function reservationStatus(reservationId) {
  const [row] = await sql(`SELECT status FROM reservations WHERE id = :reservationId`, {
    reservationId,
  });
  return row.status;
}

describe('webhook signature (12.4.5)', () => {
  it('missing, wrong or malformed signature, or a tampered body → 400, nothing stored or logged', async () => {
    const { payment } = await pendingPayment();
    const entity = entityOf(payment);
    const body = bodyOf('payment.captured', entity);
    const signature = hmac(env.RAZORPAY_WEBHOOK_SECRET, body);
    const tampered = body.replace(`"amount":${entity.amount}`, '"amount":100');
    expect(tampered).not.toBe(body);
    const moduleLogs = ['info', 'warn', 'error'].map((level) => vi.spyOn(logger, level));
    logLines.length = 0;

    for (const [sent, options] of [
      [body, { signature: null }],
      [body, { signature: hmac('another-secret', body) }],
      [body, { signature: hmac(env.RAZORPAY_KEY_SECRET, body) }], // the key secret is not it
      [body, { signature: signature.slice(0, 40) }],
      [body, { signature: 'not-hex' }],
      [tampered, { signature }],
      [`${body} `, { signature }], // same JSON, other bytes
    ]) {
      const res = await postWebhook(sent, options);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    }

    expect(await webhooksOfOrder(payment.gatewayOrderId)).toEqual([]);
    expect(await stored(payment.id)).toEqual({ status: 'PENDING', gatewayPaymentId: null });
    expect(logLines.length).toBeGreaterThan(0);
    const logged = logLines.join('') + JSON.stringify(moduleLogs.map((spy) => spy.mock.calls));
    for (const secret of [CUSTOMER_EMAIL, entity.id, payment.gatewayOrderId, signature]) {
      expect(logged).not.toContain(secret);
    }
  });
});

describe('duplicate webhooks (12.4.4)', () => {
  it('same webhook ×10 at once, processed ×10 at once → one row, one job, one transition', async () => {
    const { payment } = await pendingPayment();
    const entity = entityOf(payment);
    const body = bodyOf('payment.captured', entity);
    const eventId = id('evt');

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => postWebhook(body, { eventId })),
    );
    expect(responses.map((res) => res.status)).toEqual(Array(10).fill(200));
    expect(responses.filter((res) => !res.body.data.duplicate)).toHaveLength(1);
    const rows = await webhooksOfOrder(payment.gatewayOrderId);
    expect(rows).toEqual([expect.objectContaining({ status: 'RECEIVED' })]);
    const jobs = await getQueue(QueueNames.PAYMENT_WEBHOOKS).getJobs(['waiting']);
    expect(jobs.filter((job) => job.id === webhookJobId(rows[0].id))).toHaveLength(1);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => processWebhookEvent(rows[0].id)),
    );
    expect(results.map((r) => r.outcome).sort()).toEqual([
      ...Array(9).fill('ALREADY_DONE'),
      'PROCESSED',
    ]);
    expect(await stored(payment.id)).toEqual({
      status: 'SUCCEEDED',
      gatewayPaymentId: entity.id,
    });
    expect(await transitions(payment.id)).toEqual([...opened, 'PENDING→SUCCEEDED']);
  });

  it('without an event id header the same body is still stored once', async () => {
    const { payment } = await pendingPayment();
    const body = bodyOf('payment.captured', entityOf(payment));
    const first = await postWebhook(body, { eventId: null });
    const second = await postWebhook(body, { eventId: null });
    expect([first.body.data.duplicate, second.body.data.duplicate]).toEqual([false, true]);
    expect(await webhooksOfOrder(payment.gatewayOrderId)).toEqual([
      expect.objectContaining({ eventIdSource: 'BODY_HASH' }),
    ]);
  });

  it('verify and two different webhooks for one capture at once → one transition, one booking', async () => {
    const pending = await pendingPayment();
    const { payment, reservationId } = pending;
    const entity = entityOf(payment);
    const [verified] = await Promise.all([
      postVerify(pending, entity),
      deliver('payment.captured', entity),
      deliver('order.paid', entity),
    ]);
    expect(verified.status).toBe(200);
    expect(verified.body.data.payment.status).toBe('SUCCEEDED');
    expect(await transitions(payment.id)).toEqual([...opened, 'PENDING→SUCCEEDED']);
    // The webhooks confirm the booking (S8-02), once.
    expect(await reservationStatus(reservationId)).toBe('CONFIRMED');
    const bookings = await sql(`SELECT id FROM bookings WHERE reservation_id = :reservationId`, {
      reservationId,
    });
    expect(bookings).toHaveLength(1);
  });

  it('a stored webhook whose job was lost is processed by the re-drive', async () => {
    const { payment } = await pendingPayment();
    await postWebhook(bodyOf('payment.captured', entityOf(payment)));
    const [{ id: webhookId }] = await webhooksOfOrder(payment.gatewayOrderId);
    await getQueue(QueueNames.PAYMENT_WEBHOOKS).remove(webhookJobId(webhookId));
    await sql(
      `UPDATE webhook_events SET created_at = now() - interval '1 minute'
       WHERE id = :webhookId RETURNING id`,
      { webhookId },
    );
    await redriveWebhookEvents();
    expect((await stored(payment.id)).status).toBe('SUCCEEDED');
  });
});

describe('out-of-order events (12.4.3, 12.4.15)', () => {
  it('authorized changes nothing; failed, then captured on the same order → SUCCEEDED', async () => {
    const { payment } = await pendingPayment();
    await deliver('payment.authorized', entityOf(payment, { status: 'authorized' }));
    expect((await stored(payment.id)).status).toBe('PENDING');
    await deliver('payment.failed', entityOf(payment, { status: 'failed' }));
    expect((await stored(payment.id)).status).toBe('FAILED');
    const captured = entityOf(payment);
    await deliver('payment.captured', captured);
    expect(await stored(payment.id)).toEqual({
      status: 'SUCCEEDED',
      gatewayPaymentId: captured.id,
    });
    expect(await transitions(payment.id)).toEqual([
      ...opened,
      'PENDING→FAILED',
      'FAILED→SUCCEEDED',
    ]);
  });

  it('late failed and authorized events after the capture never undo it', async () => {
    const { payment } = await pendingPayment();
    const captured = entityOf(payment);
    await deliver('payment.captured', captured);
    for (const status of ['failed', 'authorized']) {
      const late = await deliver(`payment.${status}`, entityOf(payment, { status }));
      expect(late).toMatchObject({ outcome: 'PROCESSED', applied: false });
    }
    expect(await stored(payment.id)).toEqual({
      status: 'SUCCEEDED',
      gatewayPaymentId: captured.id,
    });
  });
});

describe('amount and currency guard (12.4.14)', () => {
  const mismatches = [
    ['amount one paisa short', (p) => ({ amount: p.amountPaise - 1 })],
    ['amount too high', (p) => ({ amount: p.amountPaise + 1 })],
    ['other currency', () => ({ currency: 'USD' })],
  ];

  it.each(mismatches)('%s → REQUIRES_RECONCILIATION and one alert', async (_name, override) => {
    const pending = await pendingPayment();
    const { payment } = pending;
    const entity = entityOf(payment, override(payment));

    await deliver('payment.captured', entity);
    await deliver('order.paid', entity);
    const verified = await postVerify(pending, entity);

    expect(verified.body.data.payment.status).toBe('REQUIRES_RECONCILIATION');
    expect(await stored(payment.id)).toEqual({
      status: 'REQUIRES_RECONCILIATION',
      gatewayPaymentId: null,
    });
    expect(mismatchAlerts()).toEqual([
      expect.objectContaining({
        paymentId: payment.id,
        received: expect.objectContaining({
          amountPaise: entity.amount,
          currency: entity.currency,
        }),
      }),
    ]);
  });

  it('a late failed attempt does not hide the mismatch', async () => {
    const { payment } = await pendingPayment();
    await deliver('payment.captured', entityOf(payment, { amount: 100 }));
    await deliver('payment.failed', entityOf(payment, { status: 'failed' }));
    expect((await stored(payment.id)).status).toBe('REQUIRES_RECONCILIATION');
  });
});

describe('POST /payments/verify', () => {
  it('tampered signature, payment id or order id → 400; gateway not asked, nothing written', async () => {
    const pending = await pendingPayment();
    const { payment } = pending;
    const other = await pendingPayment();
    const entity = entityOf(payment);
    const good = hmac(env.RAZORPAY_KEY_SECRET, `${payment.gatewayOrderId}|${entity.id}`);
    const flipped = (good[0] === '0' ? '1' : '0') + good.slice(1);
    for (const overrides of [
      { razorpaySignature: flipped },
      { razorpayPaymentId: id('pay') },
      { razorpayOrderId: other.payment.gatewayOrderId },
      {
        // A valid signature, but for another payment's order.
        razorpayOrderId: other.payment.gatewayOrderId,
        razorpaySignature: hmac(
          env.RAZORPAY_KEY_SECRET,
          `${other.payment.gatewayOrderId}|${entity.id}`,
        ),
      },
    ]) {
      const res = await postVerify(pending, entity, overrides);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');
    }
    expect(gateway.fetchPayment).not.toHaveBeenCalled();
    expect(await transitions(payment.id)).toEqual(opened);
  });

  it("another customer's payment → 404 for verify and GET", async () => {
    const { payment } = await pendingPayment();
    const [stranger] = await customers(1);
    const verified = await postVerify({ userId: stranger, payment }, entityOf(payment));
    const read = await as(stranger, request(app).get(`${API}/payments/${payment.id}`));
    for (const res of [verified, read]) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('PAYMENT_NOT_FOUND');
    }
  });

  it('gateway timeout → 503 and the payment stays PENDING', async () => {
    const pending = await pendingPayment();
    const entity = entityOf(pending.payment);
    const call = postVerify(pending, entity);
    gateway.fetchPayment.mockRejectedValue(
      new gateway.GatewayError(gateway.GatewayErrorKind.AMBIGUOUS, { reason: 'no_response' }),
    );
    expect((await call).status).toBe(503);
    expect((await stored(pending.payment.id)).status).toBe('PENDING');
  });
});

describe('POST /payments/orders (12.4.10)', () => {
  it('8 parallel requests for one reservation → one payment, one gateway order', async () => {
    const held = await hold();
    const responses = await Promise.all(Array.from({ length: 8 }, () => postOrder(held)));
    expect(responses.filter((res) => res.status === 201)).toHaveLength(1);
    for (const res of responses.filter((r) => r.status !== 201)) {
      // Still being created by the winner, or already open and returned.
      expect([200, 409]).toContain(res.status);
      if (res.status === 409) expect(res.body.error.code).toBe('PAYMENT_IN_PROGRESS');
    }
    expect(gateway.createOrder).toHaveBeenCalledTimes(1);
    const rows = await sql(
      `SELECT status, amount_paise AS "amountPaise" FROM payments
       WHERE reservation_id = :reservationId`,
      held,
    );
    // Two seats at 20000 (fixture) plus the fee per ticket, computed by the server.
    const amountPaise = 2 * (20000 + env.CONVENIENCE_FEE_PAISE_PER_TICKET);
    expect(rows).toEqual([{ status: 'PENDING', amountPaise }]);
  });

  it('a second attempt after a failure is a new payment; a late capture stays on the first', async () => {
    const first = await pendingPayment();
    await deliver('payment.failed', entityOf(first.payment, { status: 'failed' }));
    const retry = await postOrder(first);
    expect(retry.status).toBe(201);
    const second = retry.body.data.payment;
    expect(second.id).not.toBe(first.payment.id);

    await deliver('payment.captured', entityOf(first.payment));
    expect((await stored(first.payment.id)).status).toBe('SUCCEEDED');
    expect((await stored(second.id)).status).toBe('PENDING');
  });

  it.each([
    ['timeout', 'AMBIGUOUS', 503, 'REQUIRES_RECONCILIATION'],
    ['refusal', 'REFUSED', 502, 'FAILED'],
  ])('gateway %s → %s: HTTP %i and %s', async (_name, kind, httpStatus, status) => {
    const held = await hold();
    gateway.createOrder.mockRejectedValue(new gateway.GatewayError(kind));
    expect((await postOrder(held)).status).toBe(httpStatus);
    const rows = await sql(
      `SELECT status FROM payments WHERE reservation_id = :reservationId`,
      held,
    );
    expect(rows).toEqual([{ status }]);
  });
});
