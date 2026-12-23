// Reservation concurrency suite (S5-09; CLAUDE.md §4.2 and §6, spec 12.3). Real PostgreSQL, never
// mocked: the guarantees under test are row locks, lock order and constraints. Calls the
// reservations service directly, so auth, rate limit and idempotency (their own layers) do not
// interfere. Every test seeds its own show and customers; all of it is deleted afterwards.
// Run it after any change to reservations, payments, bookings or refunds.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { createMigrator } from '../../src/database/migrator.js';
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
  reservationsOf,
  seatState,
  silentLogger,
  sql,
} from './helpers/reservationFixtures.js';

beforeAll(async () => {
  await createMigrator(sequelize, silentLogger).up();
});

afterAll(async () => {
  await cleanupSeeded();
  await closeQueues();
  await closeDatabase();
});

describe('reservation concurrency (real PostgreSQL)', () => {
  it('N=50 customers for the same seat at once → exactly one hold (12.3.1)', async () => {
    const { showId, seatIds } = await bookableShow(3);
    const users = await customers(50);

    const results = await Promise.allSettled(
      users.map((userId) => createReservation({ userId, showId, seatIds: [seatIds[0]] })),
    );

    const { won, refused, unexpected } = outcome(results);
    expect(unexpected).toEqual([]);
    expect(won).toHaveLength(1);
    expect(refused).toHaveLength(49);
    const state = await seatState(showId);
    expect(state.get(seatIds[0])).toMatchObject({
      status: 'RESERVED',
      reservationId: won[0].id,
    });
    expect(await reservationsOf(showId)).toHaveLength(1);
  });

  it('one unavailable seat in a multi-seat request → nothing is held (12.3.2)', async () => {
    const { showId, seatIds } = await bookableShow(4);
    const [first, second] = await customers(2);
    const held = await createReservation({ userId: first, showId, seatIds: [seatIds[2]] });

    await expect(
      createReservation({ userId: second, showId, seatIds: [seatIds[0], seatIds[1], seatIds[2]] }),
    ).rejects.toMatchObject({ code: 'SEATS_UNAVAILABLE', details: { seatIds: [seatIds[2]] } });

    const state = await seatState(showId);
    expect(state.get(seatIds[0]).status).toBe('AVAILABLE');
    expect(state.get(seatIds[1]).status).toBe('AVAILABLE');
    expect(state.get(seatIds[2]).reservationId).toBe(held.id);
    expect(await reservationsOf(showId)).toHaveLength(1);
  });

  it('overlapping multi-seat requests at once → one wins, the loser holds nothing', async () => {
    const users = await customers(40);
    for (let round = 0; round < 20; round += 1) {
      const { showId, seatIds } = await bookableShow(3);
      const [a, b, c] = seatIds;
      const [left, right] = users.slice(round * 2, round * 2 + 2);

      const results = await Promise.allSettled([
        createReservation({ userId: left, showId, seatIds: [a, b] }),
        createReservation({ userId: right, showId, seatIds: [b, c] }),
      ]);

      const { won, refused, unexpected } = outcome(results);
      expect(unexpected).toEqual([]);
      expect(won).toHaveLength(1);
      expect(refused).toHaveLength(1);
      const state = await seatState(showId);
      const loserOnly = won[0].seats.some((seat) => seat.seatId === a) ? c : a;
      expect(state.get(loserOnly).status).toBe('AVAILABLE');
      expect(state.get(b).reservationId).toBe(won[0].id);
    }
  });

  it('opposite-order seat sets at once → no deadlock reaches the client (12.3.9)', async () => {
    const users = await customers(60);
    for (let round = 0; round < 30; round += 1) {
      const { showId, seatIds } = await bookableShow(2);
      const [a, b] = seatIds;
      const [left, right] = users.slice(round * 2, round * 2 + 2);

      const results = await Promise.allSettled([
        createReservation({ userId: left, showId, seatIds: [a, b] }),
        createReservation({ userId: right, showId, seatIds: [b, a] }),
      ]);

      const { won, refused, unexpected } = outcome(results);
      expect(unexpected).toEqual([]); // no 40P01, no RESOURCE_BUSY, no 500
      expect(won).toHaveLength(1);
      expect(refused).toHaveLength(1);
      expect(won[0].seats).toHaveLength(2);
    }
  });

  it('many overlapping sets in random order → every seat held at most once, lines match', async () => {
    const { showId, seatIds } = await bookableShow(8);
    const users = await customers(30);
    const shuffled = (list) => [...list].sort(() => Math.random() - 0.5);

    const results = await Promise.allSettled(
      users.map((userId) =>
        createReservation({ userId, showId, seatIds: shuffled(seatIds).slice(0, 3) }),
      ),
    );

    const { won, unexpected } = outcome(results);
    expect(unexpected).toEqual([]);
    expect(won.length).toBeGreaterThanOrEqual(1);
    const heldSeats = won.flatMap((reservation) => reservation.seats.map((seat) => seat.seatId));
    expect(new Set(heldSeats).size).toBe(heldSeats.length); // no seat in two holds
    const state = await seatState(showId);
    for (const reservation of won) {
      for (const seat of reservation.seats) {
        expect(state.get(seat.seatId).reservationId).toBe(reservation.id);
      }
    }
    const reserved = [...state.values()].filter((seat) => seat.status === 'RESERVED');
    expect(reserved).toHaveLength(heldSeats.length);
    expect(await reservationsOf(showId)).toHaveLength(won.length);
  });

  it('20 customers for a seat whose hold has expired → exactly one takes it over (S5-08)', async () => {
    const { showId, seatIds } = await bookableShow(2);
    const [owner, ...racers] = await customers(21);
    const old = await createReservation({ userId: owner, showId, seatIds: [seatIds[0]] });
    await expire(old.id);

    const results = await Promise.allSettled(
      racers.map((userId) => createReservation({ userId, showId, seatIds: [seatIds[0]] })),
    );

    const { won, refused, unexpected } = outcome(results);
    expect(unexpected).toEqual([]);
    expect(won).toHaveLength(1);
    expect(refused).toHaveLength(19);
    expect((await seatState(showId)).get(seatIds[0]).reservationId).toBe(won[0].id);

    // Releasing the old hold afterwards never touches the taken-over seat.
    await releaseReservation({ userId: owner, reservationId: old.id });
    expect((await seatState(showId)).get(seatIds[0]).reservationId).toBe(won[0].id);
  });

  it('release racing another customer’s hold on the same seat → consistent every time (S5-07)', async () => {
    const [holder, other] = await customers(2);
    for (let round = 0; round < 15; round += 1) {
      const { showId, seatIds } = await bookableShow(1);
      const held = await createReservation({ userId: holder, showId, seatIds });

      const [release, take] = await Promise.allSettled([
        releaseReservation({ userId: holder, reservationId: held.id }),
        createReservation({ userId: other, showId, seatIds }),
      ]);

      expect(release.status).toBe('fulfilled');
      const seat = (await seatState(showId)).get(seatIds[0]);
      if (take.status === 'fulfilled') {
        expect(seat).toMatchObject({ status: 'RESERVED', reservationId: take.value.id });
        await releaseReservation({ userId: other, reservationId: take.value.id });
      } else {
        expect(take.reason.code).toBe('SEATS_UNAVAILABLE');
        expect(seat).toMatchObject({ status: 'AVAILABLE', reservationId: null });
      }
    }
  });

  it('one customer’s parallel holds never pass the D4 total limit (S5-04)', async () => {
    const [userId] = await customers(1);
    const shows = [];
    for (let i = 0; i < 4; i += 1) shows.push(await bookableShow(2));

    const results = await Promise.allSettled(
      shows.flatMap(({ showId, seatIds }) => [
        createReservation({ userId, showId, seatIds: [seatIds[0]] }),
        createReservation({ userId, showId, seatIds: [seatIds[1]] }),
      ]),
    );

    const { won, unexpected } = outcome(results, [
      'SHOW_RESERVATION_EXISTS',
      'RESERVATION_LIMIT_REACHED',
    ]);
    expect(unexpected).toEqual([]);
    expect(won).toHaveLength(2); // RESERVATION_MAX_ACTIVE_TOTAL (D4 default)
    expect(new Set(won.map((reservation) => reservation.showId)).size).toBe(2);
  });

  // S6-08: the expiry job (S6-03) and the sweeper (S6-04) racing the owner and each other.
  const statusOf = async (reservationId) =>
    (await sql(`SELECT status FROM reservations WHERE id = :reservationId`, { reservationId }))[0]
      .status;

  it('cancel racing expiry jobs and the sweeper at expiry → one terminal state, one writer', async () => {
    const users = await customers(20);
    for (const userId of users) {
      const { showId, seatIds } = await bookableShow(2);
      const held = await createReservation({ userId, showId, seatIds });
      // Expires 40 ms from now (database clock), so each racer may land before or after it.
      await sql(
        `UPDATE reservations SET expires_at = now() + interval '40 milliseconds'
         WHERE id = :id RETURNING id`,
        { id: held.id },
      );
      await new Promise((resolve) => setTimeout(resolve, 35));

      const [release, jobA, jobB, sweep] = await Promise.allSettled([
        releaseReservation({ userId, reservationId: held.id }),
        expireReservation(held.id),
        expireReservation(held.id),
        sweepExpiredReservations(),
      ]);

      for (const r of [release, jobA, jobB, sweep]) expect(r.status).toBe('fulfilled');
      const status = await statusOf(held.id);
      expect(['CANCELLED', 'EXPIRED']).toContain(status);
      // At most one of the jobs and the sweeper wrote EXPIRED; none of them if the cancel won.
      const expiryWrites =
        [jobA, jobB].filter((r) => r.value.outcome === 'EXPIRED').length + sweep.value.expired;
      expect(expiryWrites).toBeLessThanOrEqual(status === 'EXPIRED' ? 1 : 0);
      for (const r of [jobA, jobB]) {
        expect(['EXPIRED', 'NOT_ACTIVE', 'NOT_DUE']).toContain(r.value.outcome);
      }
      for (const seat of (await seatState(showId)).values()) {
        expect(seat).toMatchObject({ status: 'AVAILABLE', reservationId: null });
      }
    }
  });

  it('duplicate expiry jobs + sweeper + a new hold on the seat → expired once, new hold kept', async () => {
    const users = await customers(20);
    for (let round = 0; round < 10; round += 1) {
      const { showId, seatIds } = await bookableShow(2);
      const [owner, taker] = users.slice(round * 2, round * 2 + 2);
      const old = await createReservation({ userId: owner, showId, seatIds });
      await expire(old.id);

      const [take, sweep, ...jobs] = await Promise.allSettled([
        createReservation({ userId: taker, showId, seatIds: [seatIds[0]] }),
        sweepExpiredReservations(),
        ...Array.from({ length: 5 }, () => expireReservation(old.id)),
      ]);

      expect(take.status).toBe('fulfilled');
      expect(sweep.status).toBe('fulfilled');
      for (const job of jobs) expect(job.status).toBe('fulfilled');
      const outcomes = jobs.map((job) => job.value.outcome);
      for (const o of outcomes) expect(['EXPIRED', 'NOT_ACTIVE']).toContain(o);
      // Exactly one writer expired the hold: one job or the sweeper.
      expect(outcomes.filter((o) => o === 'EXPIRED').length + sweep.value.expired).toBe(1);
      expect(await statusOf(old.id)).toBe('EXPIRED');

      const state = await seatState(showId);
      expect(state.get(seatIds[0])).toMatchObject({
        status: 'RESERVED',
        reservationId: take.value.id,
      });
      expect(state.get(seatIds[1])).toMatchObject({ status: 'AVAILABLE', reservationId: null });
      expect(await statusOf(take.value.id)).toBe('ACTIVE');
    }
  });
});
