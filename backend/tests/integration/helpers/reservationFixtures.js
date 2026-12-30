// Seed and cleanup helpers for reservation integration tests (S5-09, S6-06). Real PostgreSQL:
// every test seeds its own show and customers in SQL; cleanupSeeded() deletes all of it (and the
// expiry jobs the seeded reservations scheduled), children first.
import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../../../src/config/database.js';
import { env } from '../../../src/config/env.js';
import {
  bookingConfirmationJobId,
  getQueue,
  QueueNames,
  reservationExpiryJobId,
  webhookJobId,
} from '../../../src/shared/queue/queues.js';

export const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
export const tag = `cc${Date.now().toString(36)}`;
const created = { users: [], movies: [], cities: [] };

export async function sql(query, replacements = {}) {
  return sequelize.query(query, { replacements, type: QueryTypes.SELECT });
}

/** Inserts n customers (they never log in here; the hash is a placeholder). */
export async function customers(n) {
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
export async function bookableShow(seats) {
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

/** A captured payment for a hold of `seats` seats, as verify or a webhook would have left it. */
export async function capturedPayment(reservationId, seats) {
  const id = () => randomUUID().replaceAll('-', '').slice(0, 12);
  const subtotal = seats * 20000;
  const fee = seats * env.CONVENIENCE_FEE_PAISE_PER_TICKET;
  const [row] = await sql(
    `INSERT INTO payments (reservation_id, status, gateway_order_id, gateway_payment_id,
                           subtotal_paise, fee_paise, amount_paise)
     VALUES (:reservationId, 'SUCCEEDED', :orderId, :gatewayPaymentId, :subtotal, :fee, :amount)
     RETURNING id, gateway_payment_id AS "gatewayPaymentId", subtotal_paise AS "subtotalPaise",
               amount_paise AS "amountPaise"`,
    {
      reservationId,
      orderId: `order_${tag}${id()}`,
      gatewayPaymentId: `pay_${tag}${id()}`,
      subtotal,
      fee,
      amount: subtotal + fee,
    },
  );
  return row;
}

/** show_seats state of one show, keyed by physical seat id. */
export async function seatState(showId) {
  const rows = await sql(
    `SELECT seat_id AS "seatId", status, reservation_id AS "reservationId"
     FROM show_seats WHERE show_id = :showId`,
    { showId },
  );
  return new Map(rows.map((row) => [row.seatId, row]));
}

export async function reservationsOf(showId) {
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
export async function expire(reservationId) {
  await sql(
    `UPDATE reservations
     SET created_at = created_at - interval '20 minutes',
         expires_at = created_at - interval '12 minutes'
     WHERE id = :reservationId RETURNING id`,
    { reservationId },
  );
}

/** Splits allSettled results; anything but a 409 refusal is reported as unexpected. */
export function outcome(results, allowedCodes = ['SEATS_UNAVAILABLE']) {
  const won = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const refused = results.filter(
    (r) => r.status === 'rejected' && allowedCodes.includes(r.reason?.code),
  );
  const unexpected = results
    .filter((r) => r.status === 'rejected' && !allowedCodes.includes(r.reason?.code))
    .map((r) => r.reason?.code ?? r.reason?.message);
  return { won, refused, unexpected };
}

/**
 * Deletes everything seeded through these helpers, children first (reservations and users are
 * RESTRICT-referenced), and the expiry jobs its reservations scheduled. Needs the queue Redis
 * reachable for the job removal. Also their payments, refunds, bookings and outbox events (S8-02,
 * S8-04), and the webhooks (with their jobs) whose payload carries this run's `tag` (S7-08).
 */
export async function cleanupSeeded() {
  // Children first; reservations and users are RESTRICT-referenced.
  const params = { users: created.users, movies: created.movies, cities: created.cities };
  if (created.users.length > 0) {
    // Expiry jobs scheduled by createReservation (S6-02), on the test queue Redis (DB 1).
    const reservations = await sql(`SELECT id FROM reservations WHERE user_id IN (:users)`, params);
    const expiryQueue = getQueue(QueueNames.RESERVATION_EXPIRY);
    await Promise.all(reservations.map(({ id }) => expiryQueue.remove(reservationExpiryJobId(id))));
    await sequelize.query(`DELETE FROM notifications WHERE user_id IN (:users)`, {
      replacements: params,
    });
    const payments = `SELECT p.id FROM payments p JOIN reservations r ON r.id = p.reservation_id
                      WHERE r.user_id IN (:users)`;
    await sequelize.query(`DELETE FROM payment_events WHERE payment_id IN (${payments})`, {
      replacements: params,
    });
    const paymentRows = await sql(payments, params);
    const paymentQueue = getQueue(QueueNames.PAYMENT_WEBHOOKS);
    await Promise.all(
      paymentRows.map(({ id }) => paymentQueue.remove(bookingConfirmationJobId(id))),
    );
    const refunds = `SELECT id FROM refunds WHERE payment_id IN (${payments})`;
    await sequelize.query(`DELETE FROM outbox_events WHERE aggregate_id IN (${refunds})`, {
      replacements: params,
    });
    await sequelize.query(`DELETE FROM refund_events WHERE refund_id IN (${refunds})`, {
      replacements: params,
    });
    await sequelize.query(`DELETE FROM refunds WHERE payment_id IN (${payments})`, {
      replacements: params,
    });
    await sequelize.query(`DELETE FROM payments WHERE id IN (${payments})`, {
      replacements: params,
    });
    const bookings = `SELECT id FROM bookings WHERE user_id IN (:users)`;
    await sequelize.query(
      `DELETE FROM outbox_events WHERE aggregate_id IN (${bookings})
         OR aggregate_id IN (SELECT show_id FROM bookings WHERE user_id IN (:users))`,
      { replacements: params },
    );
    await sequelize.query(`DELETE FROM tickets WHERE booking_id IN (${bookings})`, {
      replacements: params,
    });
    await sequelize.query(`DELETE FROM booking_seats WHERE booking_id IN (${bookings})`, {
      replacements: params,
    });
    await sequelize.query(`DELETE FROM bookings WHERE user_id IN (:users)`, {
      replacements: params,
    });
    const webhooks = await sql(
      `DELETE FROM webhook_events WHERE strpos(payload::text, :tag) > 0 RETURNING id`,
      { tag },
    );
    if (webhooks.length > 0) {
      const webhookQueue = getQueue(QueueNames.PAYMENT_WEBHOOKS);
      await Promise.all(webhooks.map(({ id }) => webhookQueue.remove(webhookJobId(id))));
    }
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
      `DELETE FROM outbox_events
       WHERE aggregate_id IN (SELECT id FROM shows WHERE movie_id IN (:movies))`,
      { replacements: params },
    );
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
}
