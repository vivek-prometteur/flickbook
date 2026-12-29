// Live seat updates (S10-07; spec 12.7.11; CLAUDE.md §4.8). Real PostgreSQL, Redis, WebSockets and
// socket.io-client. The worker's part runs in this process, but reaches the API's sockets only
// through Redis, as in production.
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { io as connectTo } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { env } from '../../src/config/env.js';
import { logger } from '../../src/config/logger.js';
import { closeRedis, connectRedis, redisCache } from '../../src/config/redis.js';
import { createMigrator } from '../../src/database/migrator.js';
import { signAccessToken } from '../../src/modules/auth/accessToken.js';
import { cancelBooking } from '../../src/modules/bookings/bookingCancellation.js';
import { publishDueEvents } from '../../src/modules/outbox/outbox.publisher.js';
import { confirmPaidPayment } from '../../src/modules/payments/payments.service.js';
import {
  createReservation,
  releaseReservation,
  sweepExpiredReservations,
} from '../../src/modules/reservations/reservations.service.js';
import { createOutboxSubscribers } from '../../src/outboxSubscribers.js';
import { closeQueues } from '../../src/shared/queue/queues.js';
import { createShowBroadcaster } from '../../src/sockets/showBroadcaster.js';
import { MAX_SHOWS_PER_SOCKET, startSocketServer } from '../../src/sockets/socketServer.js';
import {
  bookableShow,
  capturedPayment,
  cleanupSeeded,
  customers,
  expire,
  outcome,
  silentLogger,
  sql,
} from './helpers/reservationFixtures.js';

const EVENTS = ['seat:reserved', 'seat:released', 'seat:booked', 'show:cancelled'];
let app;
let server;
let sockets;
let url;
let broadcast;
let clients = [];

const publish = () => publishDueEvents(createOutboxSubscribers({ broadcast }));
const tokenOf = (id) => signAccessToken({ id, role: 'CUSTOMER' }).accessToken;

beforeAll(async () => {
  await createMigrator(sequelize, silentLogger).up();
  await connectRedis(silentLogger);
  app = createApp({ logger, corsOrigins: ['http://localhost:5173'], readinessChecks: {} });
  server = createServer(app);
  sockets = startSocketServer({ httpServer: server, logger });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
  broadcast = createShowBroadcaster();
});

afterEach(() => {
  clients.forEach((client) => client.disconnect());
  clients = [];
  vi.restoreAllMocks();
});

afterAll(async () => {
  // As on shutdown, with a client still connected: it must not keep the server open.
  const [userId] = await customers(1);
  const last = client(tokenOf(userId));
  await nextOf(last, 'connect');
  const closed = new Promise((resolve) => server.close(resolve));
  sockets.close();
  await closed;
  last.disconnect();
  await cleanupSeeded();
  await closeQueues();
  await closeRedis();
  await closeDatabase();
});

function client(token) {
  const socket = connectTo(url, {
    transports: ['websocket'],
    forceNew: true,
    auth: { token },
    reconnectionDelay: 50,
    reconnectionDelayMax: 100,
  });
  clients.push(socket);
  return socket;
}

const nextOf = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
const join = (socket, showId) => socket.timeout(5000).emitWithAck('show:join', { showId });

/** A signed-in page watching a show; `events` is everything it was told. */
async function watcher(showId) {
  const [userId] = await customers(1);
  const socket = client(tokenOf(userId));
  const events = [];
  for (const name of EVENTS) socket.on(name, (payload) => events.push({ name, ...payload }));
  let probed = false;
  socket.on('probe', () => (probed = true));
  await nextOf(socket, 'connect');
  expect(await join(socket, showId)).toEqual({ ok: true });
  // The server subscribes to Redis in the background after it starts.
  await vi.waitFor(async () => {
    await broadcast({ eventType: 'probe', payload: { showId } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(probed).toBe(true);
  }, 5000);
  return { socket, events, userId };
}

const eventsArrive = (watching, count) =>
  vi.waitFor(() => expect(watching.events).toHaveLength(count), 3000);

async function seatMap(showId) {
  const { body } = await request(app).get(`/api/v1/shows/${showId}/seats`).expect(200);
  return body.data;
}

it('refuses a missing or expired token, and closes the connection when the token expires', async () => {
  const [userId] = await customers(1);
  const sign = (expiresIn) =>
    jwt.sign({ role: 'CUSTOMER' }, env.JWT_ACCESS_SECRET, {
      subject: userId,
      issuer: 'flickbook',
      audience: 'flickbook-api',
      expiresIn,
    });
  for (const token of [undefined, 'nonsense', sign(-5)]) {
    const error = await nextOf(client(token), 'connect_error');
    expect(error.data).toEqual({ code: 'UNAUTHENTICATED' });
  }
  const shortLived = client(sign(2));
  await nextOf(shortLived, 'connect');
  expect(await nextOf(shortLived, 'disconnect')).toBe('io server disconnect');
});

it('lets a client watch only shows that exist, and only a few at once', async () => {
  const { showId } = await bookableShow(1);
  const { socket } = await watcher(showId);
  const codeOf = async (id) => (await join(socket, id)).error?.code;
  expect(await codeOf('not-a-uuid')).toBe('VALIDATION_ERROR');
  expect(await codeOf('3f0e8a52-6c57-4a0e-9f0e-1b8f2f0a9d11')).toBe('SHOW_NOT_FOUND');

  const more = [];
  for (let i = 0; i < MAX_SHOWS_PER_SOCKET; i += 1) more.push((await bookableShow(1)).showId);
  const codes = await Promise.all(more.map(codeOf));
  expect(codes.filter((code) => code === 'TOO_MANY_SHOWS_WATCHED')).toHaveLength(1);
  await socket.timeout(5000).emitWithAck('show:leave', { showId });
  expect(await codeOf(more[codes.indexOf('TOO_MANY_SHOWS_WATCHED')])).toBeUndefined();
});

it('shows a hold and its release to everyone watching that show, without saying whose', async () => {
  const { showId, seatIds } = await bookableShow(3);
  const other = await bookableShow(1);
  const [first, second, elsewhere] = [
    await watcher(showId),
    await watcher(showId),
    await watcher(other.showId),
  ];
  const picked = [seatIds[0], seatIds[2]];
  const { id: reservationId } = await createReservation({
    userId: first.userId,
    showId,
    seatIds: picked,
  });
  expect(first.events).toEqual([]); // nothing before the outbox is published
  await publish();
  await eventsArrive(first, 1);
  await eventsArrive(second, 1);
  const sorted = [...picked].sort();
  for (const { events } of [first, second]) {
    expect({ ...events[0], seatIds: [...events[0].seatIds].sort() }).toEqual({
      name: 'seat:reserved',
      showId,
      seatIds: sorted,
      status: 'RESERVED',
      version: 1,
    });
  }

  await releaseReservation({ userId: first.userId, reservationId });
  await publish();
  await eventsArrive(second, 2);
  expect(second.events[1]).toMatchObject({
    name: 'seat:released',
    status: 'AVAILABLE',
    version: 2,
  });
  expect(elsewhere.events).toEqual([]);
});

it('numbers every change of a show without gaps, also with many at once', async () => {
  const { showId, seatIds } = await bookableShow(12);
  const watching = await watcher(showId);
  const users = await customers(24);
  // Two customers per seat: 12 holds, 12 refusals, which are no change and take no number.
  const results = await Promise.allSettled(
    users.map((userId, i) => createReservation({ userId, showId, seatIds: [seatIds[i % 12]] })),
  );
  const { won, unexpected } = outcome(results);
  expect(unexpected).toEqual([]);
  expect(won).toHaveLength(12);

  // One is booked and then cancelled, one expires.
  const owner = users[results.findIndex((result) => result.value === won[0])];
  const payment = await capturedPayment(won[0].id, 1);
  const { bookingId } = await confirmPaidPayment(payment.id);
  await cancelBooking({ userId: owner, bookingId });
  await expire(won[1].id);
  await sweepExpiredReservations();

  await publish();
  await eventsArrive(watching, 15);
  const versions = watching.events.map((event) => event.version).sort((a, b) => a - b);
  expect(versions).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));

  // Applying the events in order gives exactly what the API says at that version.
  const map = await seatMap(showId);
  expect(map.version).toBe(15);
  const seen = new Map(seatIds.map((id) => [id, 'AVAILABLE']));
  for (const event of [...watching.events].sort((a, b) => a.version - b.version)) {
    for (const id of event.seatIds) seen.set(id, event.status);
  }
  expect(new Map(map.seats.map((seat) => [seat.seatId, seat.status]))).toEqual(seen);
});

it('recovers after the connection was killed: joins again and reads what it missed', async () => {
  const { showId, seatIds } = await bookableShow(3);
  const watching = await watcher(showId);
  const [a, b, c] = await customers(3);
  await createReservation({ userId: a, showId, seatIds: [seatIds[0]] });
  await publish();
  await eventsArrive(watching, 1);

  const { socket } = watching;
  const dropped = nextOf(socket, 'disconnect');
  socket.io.engine.close(); // the network is gone; the client was not told to stop
  await dropped;
  await createReservation({ userId: b, showId, seatIds: [seatIds[1]] });
  await publish();

  if (!socket.connected) await nextOf(socket, 'connect');
  expect(await join(socket, showId)).toEqual({ ok: true });
  const map = await seatMap(showId);
  expect(map.version).toBe(2);
  expect(map.seats.map((seat) => seat.status)).toEqual(['RESERVED', 'RESERVED', 'AVAILABLE']);

  await createReservation({ userId: c, showId, seatIds: [seatIds[2]] });
  await publish();
  await vi.waitFor(() => expect(watching.events.at(-1).version).toBe(map.version + 1), 3000);
});

it('keeps the event for later when Redis does not take it; the hold is not affected', async () => {
  const { showId, seatIds } = await bookableShow(1);
  const watching = await watcher(showId);
  vi.spyOn(redisCache, 'publish').mockRejectedValue(new Error('Redis is down'));
  vi.spyOn(logger, 'warn').mockImplementation(() => {});
  await createReservation({ userId: watching.userId, showId, seatIds });
  expect((await publish()).failed).toBeGreaterThan(0);
  const eventOf = () =>
    sql(`SELECT status, last_error AS "error" FROM outbox_events WHERE aggregate_id = :showId`, {
      showId,
    });
  expect(await eventOf()).toEqual([{ status: 'PENDING', error: 'Redis is down' }]);
  expect((await seatMap(showId)).seats[0].status).toBe('RESERVED');

  vi.restoreAllMocks();
  await sql(
    `UPDATE outbox_events SET next_attempt_at = now() WHERE aggregate_id = :showId RETURNING id`,
    { showId },
  );
  await publish();
  await eventsArrive(watching, 1);
  expect((await eventOf())[0].status).toBe('PUBLISHED');
});
