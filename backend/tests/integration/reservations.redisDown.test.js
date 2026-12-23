// Queue Redis outage (S6-06; CLAUDE.md §4.1, R6, R19; spec 12.6). Real PostgreSQL and the real
// test queue Redis, reached through a TCP proxy the test switches off and on, so the API's
// BullMQ producer sees Redis vanish and return inside one process (as in production), not just
// a wrong URL at boot. Checks that:
// - a hold made while the queue Redis is down still commits and returns in bounded time, with a
//   warning (S6-02, best effort);
// - the producer recovers by itself once Redis is back (first connect failed, and later a drop);
//   an add that timed out before the first connect is sent late, one after a drop is not;
// - the sweeper (S6-04) expires the holds that never got a job: its database work needs no Redis,
//   and once Redis is back the scheduled sweep job runs through a real BullMQ worker.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTcpProxy, freePort } from './helpers/tcpProxy.js';

// Route the queue Redis through the proxy before any src module reads the config.
const target = new URL(process.env.REDIS_QUEUE_URL);
const proxyPort = await freePort();
const proxy = createTcpProxy({
  listenPort: proxyPort,
  targetHost: target.hostname,
  targetPort: Number(target.port),
});
process.env.REDIS_QUEUE_URL = `redis://127.0.0.1:${proxyPort}${target.pathname}`;

const { env } = await import('../../src/config/env.js');
const { logger } = await import('../../src/config/logger.js');
const { closeDatabase, sequelize } = await import('../../src/config/database.js');
const { createMigrator } = await import('../../src/database/migrator.js');
const { createReservation, sweepExpiredReservations } =
  await import('../../src/modules/reservations/reservations.service.js');
const { reservationMaintenanceHandlers } =
  await import('../../src/modules/reservations/reservations.jobs.js');
const { closeQueues, getQueue, JobNames, QueueNames, reservationExpiryJobId } =
  await import('../../src/shared/queue/queues.js');
const { startWorkers } = await import('../../src/shared/queue/workers.js');
const { withTimeout } = await import('../../src/shared/utils/withTimeout.js');
const { bookableShow, cleanupSeeded, customers, expire, seatState, silentLogger, sql } =
  await import('./helpers/reservationFixtures.js');

// A request must not wait much longer than the enqueue timeout when Redis is gone.
const MAX_CREATE_MS = env.QUEUE_ENQUEUE_TIMEOUT_MS + 1500;
// BullMQ reconnects with a backoff of up to 20 s; allow that plus a margin.
const RECONNECT_WAIT_MS = 30000;

async function statusOf(reservationId) {
  const [row] = await sql(`SELECT status FROM reservations WHERE id = :reservationId`, {
    reservationId,
  });
  return row.status;
}

/**
 * Waits until the API's expiry-queue producer answers a real command again (a job lookup, each
 * try bounded to 1 s); returns how long that took. Not `queue.client.ping()`: in BullMQ 6 that
 * promise can resolve to undefined after a failed first connect even though commands work.
 */
async function waitForQueue() {
  const started = Date.now();
  const queue = getQueue(QueueNames.RESERVATION_EXPIRY);
  for (;;) {
    try {
      await withTimeout(queue.getJob('s6-06-probe'), 1000, 'queue probe');
      return Date.now() - started;
    } catch {
      if (Date.now() - started > RECONNECT_WAIT_MS) {
        throw new Error('Queue producer did not reconnect');
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

/** Creates a hold, timing it and capturing the "could not schedule" warning, if any. */
async function holdTimed(params) {
  const warn = vi.spyOn(logger, 'warn');
  const started = Date.now();
  try {
    const reservation = await createReservation(params);
    const warned = warn.mock.calls.some(
      ([fields, message]) =>
        fields?.reservationId === reservation.id && /expiry job/.test(String(message)),
    );
    return { reservation, ms: Date.now() - started, warned };
  } finally {
    warn.mockRestore();
  }
}

/** One customer, one bookable 2-seat show. */
async function scenario() {
  const { showId, seatIds } = await bookableShow(2);
  const [userId] = await customers(1);
  return { userId, showId, seatIds };
}

beforeAll(async () => {
  await createMigrator(sequelize, silentLogger).up();
});

afterAll(async () => {
  // Cleanup removes expiry jobs, so Redis must be reachable again.
  await proxy.start();
  await waitForQueue();
  await cleanupSeeded();
  await closeQueues();
  await closeDatabase();
  await proxy.stop();
});

describe('queue Redis down (S6-06)', { timeout: 60000 }, () => {
  const holds = {};

  it('Redis down from the start: the hold commits, the call returns in bounded time, no job', async () => {
    const s = await scenario();
    const { reservation, ms, warned } = await holdTimed({
      userId: s.userId,
      showId: s.showId,
      seatIds: [s.seatIds[0]],
    });
    holds.firstDown = { ...s, reservation };

    expect(ms).toBeLessThan(MAX_CREATE_MS);
    expect(warned).toBe(true);
    expect(reservation.status).toBe('ACTIVE');
    expect(await statusOf(reservation.id)).toBe('ACTIVE');
    expect((await seatState(s.showId)).get(s.seatIds[0])).toMatchObject({
      status: 'RESERVED',
      reservationId: reservation.id,
    });
  });

  it('Redis back: the producer recovers and the next hold gets its expiry job', async () => {
    await proxy.start();
    const reconnectMs = await waitForQueue();
    expect(reconnectMs).toBeLessThan(RECONNECT_WAIT_MS);

    const s = await scenario();
    const { reservation, warned } = await holdTimed({
      userId: s.userId,
      showId: s.showId,
      seatIds: [s.seatIds[0]],
    });
    holds.up = { ...s, reservation };

    expect(warned).toBe(false);
    const queue = getQueue(QueueNames.RESERVATION_EXPIRY);
    const job = await queue.getJob(reservationExpiryJobId(reservation.id));
    expect(job?.data).toEqual({ reservationId: reservation.id });
    expect(await job.getState()).toBe('delayed');
    // The hold made before the producer had ever connected: our timeout gave up on its add, but
    // BullMQ kept that add waiting for the first connection and sent it now. Harmless: one job
    // per reservation id, and the processor decides from the database.
    const late = await queue.getJob(reservationExpiryJobId(holds.firstDown.reservation.id));
    expect(late?.data).toEqual({ reservationId: holds.firstDown.reservation.id });
  });

  it('Redis drops while running: the hold still commits in bounded time, no job', async () => {
    await proxy.stop();
    const s = await scenario();
    const { reservation, ms, warned } = await holdTimed({
      userId: s.userId,
      showId: s.showId,
      seatIds: [s.seatIds[0], s.seatIds[1]],
    });
    holds.dropped = { ...s, reservation };

    expect(ms).toBeLessThan(MAX_CREATE_MS);
    expect(warned).toBe(true);
    expect(await statusOf(reservation.id)).toBe('ACTIVE');
    const seats = await seatState(s.showId);
    for (const seatId of s.seatIds) {
      expect(seats.get(seatId)).toMatchObject({
        status: 'RESERVED',
        reservationId: reservation.id,
      });
    }
  });

  it('sweeper (database only) expires the job-less holds while Redis is still down', async () => {
    await expire(holds.firstDown.reservation.id);
    await expire(holds.dropped.reservation.id);

    const result = await sweepExpiredReservations();
    expect(result.expired).toBeGreaterThanOrEqual(2);

    expect(await statusOf(holds.firstDown.reservation.id)).toBe('EXPIRED');
    expect(await statusOf(holds.dropped.reservation.id)).toBe('EXPIRED');
    expect((await seatState(holds.firstDown.showId)).get(holds.firstDown.seatIds[0])).toMatchObject(
      { status: 'AVAILABLE', reservationId: null },
    );
    const dropped = await seatState(holds.dropped.showId);
    for (const seatId of holds.dropped.seatIds) {
      expect(dropped.get(seatId)).toMatchObject({ status: 'AVAILABLE', reservationId: null });
    }
    // The live hold made while Redis was up is untouched.
    expect(await statusOf(holds.up.reservation.id)).toBe('ACTIVE');
  });

  it('Redis back again: a sweep job through a real BullMQ worker expires a job-less hold', async () => {
    // One more job-less hold (Redis down), then past its expiry.
    const s = await scenario();
    const { reservation, warned } = await holdTimed({
      userId: s.userId,
      showId: s.showId,
      seatIds: [s.seatIds[0]],
    });
    expect(warned).toBe(true);
    await expire(reservation.id);

    await proxy.start();
    await waitForQueue();
    // After a drop on a live connection the add failed at once, so no late job appears.
    const expiryQueue = getQueue(QueueNames.RESERVATION_EXPIRY);
    for (const id of [holds.dropped.reservation.id, reservation.id]) {
      expect(await expiryQueue.getJob(reservationExpiryJobId(id))).toBeUndefined();
    }
    const workers = startWorkers({
      logger,
      handlers: { [QueueNames.MAINTENANCE]: reservationMaintenanceHandlers },
      concurrency: 1,
    });
    try {
      await getQueue(QueueNames.MAINTENANCE).add(
        JobNames.SWEEP_EXPIRED_RESERVATIONS,
        {},
        { attempts: 1, removeOnComplete: true, removeOnFail: true },
      );
      const started = Date.now();
      while ((await statusOf(reservation.id)) !== 'EXPIRED') {
        if (Date.now() - started > 15000) throw new Error('Sweep job did not run');
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    } finally {
      await workers.close();
    }

    expect((await seatState(s.showId)).get(s.seatIds[0])).toMatchObject({
      status: 'AVAILABLE',
      reservationId: null,
    });
    expect(await statusOf(holds.up.reservation.id)).toBe('ACTIVE');
  });
});
