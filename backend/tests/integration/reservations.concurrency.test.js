// Reservation concurrency suite (S5-09; CLAUDE.md §4.2 and §6, spec 12.3). Real PostgreSQL, never
// mocked: the guarantees under test are row locks, lock order and constraints. Calls the
// reservations service directly, so auth, rate limit and idempotency (their own layers) do not
// interfere. Every test seeds its own show and customers; all of it is deleted afterwards.
// Run it after any change to reservations, payments, bookings or refunds.
import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { createMigrator } from '../../src/database/migrator.js';
import {
  createReservation,
  releaseReservation,
} from '../../src/modules/reservations/reservations.service.js';
import {
  closeQueues,
  getQueue,
  QueueNames,
  reservationExpiryJobId,
} from '../../src/shared/queue/queues.js';

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
const tag = `cc${Date.now().toString(36)}`;
const created = { users: [], movies: [], cities: [] };

async function sql(query, replacements = {}) {
  return sequelize.query(query, { replacements, type: QueryTypes.SELECT });
}

/** Inserts n customers (they never log in here; the hash is a placeholder). */
async function customers(n) {
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    const [row] = await sql(
      `INSERT INTO users (email, password_hash, full_name)
       VALUES (:email, 'x', 'Concurrency test') RETURNING id`,
      { email: `${tag}-${randomUUID()}@example.com` },
    );
    rows.push(row.id);
  }
  created.users.push(...rows);
  return rows;
}

/**
 * A bookable show (SCHEDULED, starts in 2 days) on its own city/theatre/screen, with `seats`
 * STANDARD seats in row A, all AVAILABLE at 20000 paise.
 * @returns {Promise<{ showId: string, seatIds: string[] }>} seatIds in seat-number order.
 */
async function bookableShow(seats) {
  const [city] = await sql(`INSERT INTO cities (name, state) VALUES (:name, 'Test') RETURNING id`, {
    name: `${tag}-${randomUUID()}`,
  });
  created.cities.push(city.id);
  const [theatre] = await sql(
    `INSERT INTO theatres (city_id, name, address, timezone)
     VALUES (:cityId, 'T', 'Addr', 'Asia/Kolkata') RETURNING id`,
    { cityId: city.id },
  );
  const [screen] = await sql(
    `INSERT INTO screens (theatre_id, name) VALUES (:theatreId, 'Audi') RETURNING id`,
    { theatreId: theatre.id },
  );
  const seatRows = await sql(
    `INSERT INTO seats (screen_id, layout_version, row_label, seat_number, grid_row, grid_col,
                        category)
     SELECT :screenId, 1, 'A', n, 1, n, 'STANDARD' FROM generate_series(1, :seats) AS n
     RETURNING id, seat_number AS "seatNumber"`,
    { screenId: screen.id, seats },
  );
  const [movie] = await sql(
    `INSERT INTO movies (title, language, duration_minutes, release_date, certification)
     VALUES (:title, 'en', 120, '2026-01-01', 'UA') RETURNING id`,
    { title: `${tag}-${randomUUID()}` },
  );
  created.movies.push(movie.id);
  const [show] = await sql(
    `INSERT INTO shows (movie_id, screen_id, start_time, end_time, blocked_until)
     VALUES (:movieId, :screenId, now() + interval '2 days',
             now() + interval '2 days 2 hours', now() + interval '2 days 2 hours 20 minutes')
     RETURNING id`,
    { movieId: movie.id, screenId: screen.id },
  );
  await sql(
    `INSERT INTO show_pricing (show_id, category, price_paise)
     VALUES (:showId, 'STANDARD', 20000) RETURNING show_id`,
    { showId: show.id },
  );
  await sql(
    `INSERT INTO show_seats (show_id, seat_id, price_paise)
     SELECT :showId, id, 20000 FROM seats WHERE screen_id = :screenId RETURNING id`,
    { showId: show.id, screenId: screen.id },
  );
  seatRows.sort((a, b) => a.seatNumber - b.seatNumber);
  return { showId: show.id, seatIds: seatRows.map((row) => row.id) };
}

/** show_seats state of one show, keyed by physical seat id. */
async function seatState(showId) {
  const rows = await sql(
    `SELECT seat_id AS "seatId", status, reservation_id AS "reservationId"
     FROM show_seats WHERE show_id = :showId`,
    { showId },
  );
  return new Map(rows.map((row) => [row.seatId, row]));
}

async function reservationsOf(showId) {
  return sql(
    `SELECT r.id, r.status, array_agg(ss.seat_id ORDER BY ss.seat_id) AS "seatIds"
     FROM reservations r
     JOIN reservation_seats rs ON rs.reservation_id = r.id
     JOIN show_seats ss ON ss.id = rs.show_seat_id
     WHERE r.show_id = :showId
     GROUP BY r.id`,
    { showId },
  );
}

/** Pushes a hold past its expiry (created_at moves too: CHECK expires_at > created_at). */
async function expire(reservationId) {
  await sql(
    `UPDATE reservations
     SET created_at = created_at - interval '20 minutes',
         expires_at = created_at - interval '12 minutes'
     WHERE id = :reservationId RETURNING id`,
    { reservationId },
  );
}

/** Splits allSettled results; anything but a 409 refusal is reported as unexpected. */
function outcome(results, allowedCodes = ['SEATS_UNAVAILABLE']) {
  const won = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const refused = results.filter(
    (r) => r.status === 'rejected' && allowedCodes.includes(r.reason?.code),
  );
  const unexpected = results
    .filter((r) => r.status === 'rejected' && !allowedCodes.includes(r.reason?.code))
    .map((r) => r.reason?.code ?? r.reason?.message);
  return { won, refused, unexpected };
}

beforeAll(async () => {
  await createMigrator(sequelize, silentLogger).up();
});

afterAll(async () => {
  // Children first; reservations and users are RESTRICT-referenced.
  const params = { users: created.users, movies: created.movies, cities: created.cities };
  if (created.users.length > 0) {
    // Expiry jobs scheduled by createReservation (S6-02), on the test queue Redis (DB 1).
    const reservations = await sql(`SELECT id FROM reservations WHERE user_id IN (:users)`, params);
    const expiryQueue = getQueue(QueueNames.RESERVATION_EXPIRY);
    await Promise.all(reservations.map(({ id }) => expiryQueue.remove(reservationExpiryJobId(id))));
    await sequelize.query(
      `DELETE FROM reservation_seats WHERE reservation_id IN
         (SELECT id FROM reservations WHERE user_id IN (:users))`,
      { replacements: params },
    );
    await sequelize.query(
      `UPDATE show_seats SET status = 'AVAILABLE', reservation_id = NULL
       WHERE reservation_id IN (SELECT id FROM reservations WHERE user_id IN (:users))`,
      { replacements: params },
    );
    await sequelize.query(`DELETE FROM reservations WHERE user_id IN (:users)`, {
      replacements: params,
    });
  }
  if (created.movies.length > 0) {
    await sequelize.query(
      `DELETE FROM show_seats WHERE show_id IN (SELECT id FROM shows WHERE movie_id IN (:movies))`,
      { replacements: params },
    );
    await sequelize.query(`DELETE FROM shows WHERE movie_id IN (:movies)`, {
      replacements: params,
    });
    await sequelize.query(`DELETE FROM movies WHERE id IN (:movies)`, { replacements: params });
  }
  if (created.cities.length > 0) {
    const theatres = `SELECT id FROM theatres WHERE city_id IN (:cities)`;
    const screens = `SELECT id FROM screens WHERE theatre_id IN (${theatres})`;
    await sequelize.query(`DELETE FROM seats WHERE screen_id IN (${screens})`, {
      replacements: params,
    });
    await sequelize.query(`DELETE FROM screens WHERE id IN (${screens})`, { replacements: params });
    await sequelize.query(`DELETE FROM theatres WHERE city_id IN (:cities)`, {
      replacements: params,
    });
    await sequelize.query(`DELETE FROM cities WHERE id IN (:cities)`, { replacements: params });
  }
  if (created.users.length > 0) {
    await sequelize.query(`DELETE FROM users WHERE id IN (:users)`, { replacements: params });
  }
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
});
