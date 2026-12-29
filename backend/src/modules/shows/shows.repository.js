import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { Show, ShowPrice, ShowSeat } from './show.model.js';

/**
 * Inserts one show. Fails with ExclusionConstraintError (23P01) on an overlap with another
 * non-cancelled show of the screen, and ForeignKeyConstraintError if the movie or screen is gone.
 * @param {{ movieId: string, screenId: string, startTime: Date, endTime: Date,
 *   blockedUntil: Date }} values
 * @param {import('sequelize').Transaction} [transaction]
 */
export function create(values, transaction) {
  return Show.create(values, { transaction });
}

/**
 * Inserts a show's prices in one statement.
 * @param {string} showId
 * @param {Record<string, number>} prices Category → paise.
 * @param {import('sequelize').Transaction} transaction
 */
export function insertPrices(showId, prices, transaction) {
  const rows = Object.entries(prices).map(([category, pricePaise]) => ({
    showId,
    category,
    pricePaise,
  }));
  return ShowPrice.bulkCreate(rows, { transaction });
}

/**
 * Inserts a show's whole seat inventory in one statement (at most 1000 rows, the layout limit).
 * @param {Array<{ showId: string, seatId: string, pricePaise: number }>} rows
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertShowSeats(rows, transaction) {
  await ShowSeat.bulkCreate(rows, { transaction, returning: false });
}

// Layout-change guard (S4-11). All three run in the layout replace transaction, after the screen
// row is locked FOR UPDATE.

/**
 * Locks (FOR UPDATE, by id) the screen's shows that are not cancelled and have not started at
 * the transaction's clock. Locking serializes with a concurrent reschedule of the same show.
 * @param {string} screenId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<string[]>} Show ids.
 */
export async function lockFutureShowsOnScreen(screenId, transaction) {
  const rows = await sequelize.query(
    `
    SELECT id FROM shows
    WHERE screen_id = :screenId AND status <> 'CANCELLED' AND start_time > now()
    ORDER BY id
    FOR UPDATE
    `,
    { replacements: { screenId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.map((row) => row.id);
}

/**
 * Locks the shows' show_seats FOR UPDATE in (show_id, seat_id) order, the same per-show seat_id
 * order reservations use (R2), and returns the rows that are not AVAILABLE.
 * @param {string[]} showIds
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Array<{ showId: string, status: string }>>}
 */
export async function lockShowSeatsOfShows(showIds, transaction) {
  const rows = await sequelize.query(
    `
    SELECT show_id AS "showId", status FROM show_seats
    WHERE show_id IN (:showIds)
    ORDER BY show_id, seat_id
    FOR UPDATE
    `,
    { replacements: { showIds }, type: QueryTypes.SELECT, transaction },
  );
  return rows.filter((row) => row.status !== 'AVAILABLE');
}

/**
 * Prices of several shows.
 * @param {string[]} showIds
 * @param {import('sequelize').Transaction} transaction
 */
export function findPricesOfShows(showIds, transaction) {
  return ShowPrice.findAll({ where: { showId: showIds }, transaction });
}

/**
 * Deletes the shows' seat inventory. Only called once every row is locked and AVAILABLE, so no
 * active hold or booking refers to them; seat lines of past EXPIRED/CANCELLED holds go with them
 * (reservation_seats FK ON DELETE CASCADE, S5-01, owner-approved 2026-12-22).
 * @param {string[]} showIds
 * @param {import('sequelize').Transaction} transaction
 */
export async function deleteShowSeatsOfShows(showIds, transaction) {
  await ShowSeat.destroy({ where: { showId: showIds }, transaction });
}

/**
 * Takes the show's next event number (S10-02) and keeps its row locked until the transaction ends.
 * @param {string} showId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>}
 */
export async function nextEventVersion(showId, transaction) {
  const [row] = await sequelize.query(
    `INSERT INTO show_event_versions AS v (show_id, version) VALUES (:showId, 1)
     ON CONFLICT (show_id) DO UPDATE SET version = v.version + 1
     RETURNING version`,
    { replacements: { showId }, type: QueryTypes.SELECT, transaction },
  );
  return row.version;
}

/**
 * The database clock now, as text with its full precision. Unlike now(), which is the
 * transaction's start, it is not before a lock this transaction waited for.
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<string>}
 */
export async function readClock(transaction) {
  const [row] = await sequelize.query('SELECT CAST(clock_timestamp() AS text) AS "at"', {
    type: QueryTypes.SELECT,
    transaction,
  });
  return row.at;
}

// Seat claims (S5-03, R2, CLAUDE.md §4.2). All run in the reservation transaction.

// Request-time expiry (S5-08, R2, CLAUDE.md §4.2): a seat RESERVED by an ACTIVE reservation whose
// expires_at has passed (database clock, the one that set it) is free, even before the sweeper
// marks the hold EXPIRED. Read-only use of the reservations table, the same kind as the movies
// module's EXISTS over shows (S4-08); `r` must be reservations LEFT JOINed on ss.reservation_id.
const HOLD_EXPIRED = `(r.status = 'ACTIVE' AND r.expires_at <= now())`;
const EFFECTIVE_SEAT_STATUS = `CASE WHEN ss.status = 'RESERVED' AND ${HOLD_EXPIRED}
  THEN 'AVAILABLE' ELSE ss.status END`;

/**
 * Locks a show row FOR SHARE and returns it with whether its movie is archived. FOR SHARE waits
 * for, and blocks, a reschedule (S4-07) or layout rebuild (S4-11), which take FOR UPDATE on the
 * show, but concurrent reservations of the same show do not block each other.
 * @param {string} showId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, status: string, startTime: Date,
 *   movieArchived: boolean } | undefined>}
 */
export async function lockShowForShare(showId, transaction) {
  const [row] = await sequelize.query(
    `
    SELECT s.id, s.status, s.start_time AS "startTime",
           (m.archived_at IS NOT NULL) AS "movieArchived"
    FROM shows s
    JOIN movies m ON m.id = s.movie_id
    WHERE s.id = :showId
    FOR SHARE OF s
    `,
    { replacements: { showId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Locks the show_seats rows of the given physical seats FOR UPDATE in seat_id ascending order
 * (the fixed order that keeps two overlapping requests from deadlocking) and returns them with
 * their labels. Seats with no show_seats row (unknown, other screen, disabled) are not returned.
 * `status` is the effective one (S5-08): a seat whose hold has expired reads AVAILABLE. Only the
 * show_seats rows are locked, never the old reservation (see markSeatsReserved).
 * @param {string} showId
 * @param {string[]} seatIds Physical seat ids (seats.id), as the seat map gives them.
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Array<{ showSeatId: string, seatId: string, status: string,
 *   pricePaise: number, rowLabel: string, seatNumber: number, category: string }>>}
 */
export function lockShowSeatsForClaim(showId, seatIds, transaction) {
  return sequelize.query(
    `
    SELECT ss.id AS "showSeatId", ss.seat_id AS "seatId", ${EFFECTIVE_SEAT_STATUS} AS status,
           ss.price_paise AS "pricePaise",
           st.row_label AS "rowLabel", st.seat_number AS "seatNumber", st.category
    FROM show_seats ss
    JOIN seats st ON st.id = ss.seat_id
    LEFT JOIN reservations r ON r.id = ss.reservation_id
    WHERE ss.show_id = :showId AND ss.seat_id IN (:seatIds)
    ORDER BY ss.seat_id
    FOR UPDATE OF ss
    `,
    { replacements: { showId, seatIds }, type: QueryTypes.SELECT, transaction },
  );
}

/**
 * Marks locked free show_seats as RESERVED by a reservation: AVAILABLE ones, and (S5-08) ones
 * still RESERVED by a hold past its expiry, which move straight to the new reservation. The
 * condition is a guard: the caller has already checked it under the same lock and the same
 * transaction clock.
 * The expired hold's reservation row is read, not locked or updated: locking it here (seats, then
 * reservation) would invert the reservation → seats order of DELETE and the sweeper. It stays
 * ACTIVE but past expiry — it never counts for D4 and can never be confirmed — until DELETE or the
 * sweeper marks it EXPIRED; they release only the seats still held by it, so a taken-over seat is
 * never touched again.
 * @param {string[]} showSeatIds
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Rows changed.
 */
export async function markSeatsReserved(showSeatIds, reservationId, transaction) {
  const [, rowCount] = await sequelize.query(
    `
    UPDATE show_seats
    SET status = 'RESERVED', reservation_id = :reservationId, updated_at = now()
    WHERE id IN (:showSeatIds)
      AND (
        status = 'AVAILABLE'
        OR (
          status = 'RESERVED'
          AND EXISTS (
            SELECT 1 FROM reservations r
            WHERE r.id = show_seats.reservation_id AND ${HOLD_EXPIRED}
          )
        )
      )
    `,
    { replacements: { showSeatIds, reservationId }, type: QueryTypes.UPDATE, transaction },
  );
  return rowCount;
}

/**
 * Locks the show_seats RESERVED by a reservation FOR UPDATE in seat_id order, with their labels
 * (S8-02 booking snapshots).
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Array<{ showSeatId: string, seatId: string, rowLabel: string,
 *   seatNumber: number, category: string }>>}
 */
export function lockLabelledSeatsHeldBy(reservationId, transaction) {
  return sequelize.query(
    `
    SELECT ss.id AS "showSeatId", ss.seat_id AS "seatId",
           st.row_label AS "rowLabel", st.seat_number AS "seatNumber", st.category
    FROM show_seats ss
    JOIN seats st ON st.id = ss.seat_id
    WHERE ss.reservation_id = :reservationId AND ss.status = 'RESERVED'
    ORDER BY ss.seat_id
    FOR UPDATE OF ss
    `,
    { replacements: { reservationId }, type: QueryTypes.SELECT, transaction },
  );
}

/**
 * Marks locked show_seats RESERVED by the reservation as BOOKED (the condition is a guard).
 * @param {string[]} showSeatIds
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Rows changed.
 */
export async function markSeatsBooked(showSeatIds, reservationId, transaction) {
  const [, rowCount] = await sequelize.query(
    `
    UPDATE show_seats SET status = 'BOOKED', updated_at = now()
    WHERE id IN (:showSeatIds) AND reservation_id = :reservationId AND status = 'RESERVED'
    `,
    { replacements: { showSeatIds, reservationId }, type: QueryTypes.UPDATE, transaction },
  );
  return rowCount;
}

/**
 * Marks up to `limit` SCHEDULED shows whose end_time has passed (database clock) COMPLETED,
 * oldest end first, in one statement (S6-05). Rows another transaction holds are skipped (SKIP
 * LOCKED), never waited for; the next run takes them. `version` goes up, as on every change to
 * a show. Uses `shows_scheduled_end_idx`.
 * @param {number} limit
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Shows completed.
 */
export async function completeEndedShows(limit, transaction) {
  const [, rowCount] = await sequelize.query(
    `
    UPDATE shows SET status = 'COMPLETED', version = version + 1, updated_at = now()
    WHERE id IN (
      SELECT id FROM shows
      WHERE status = 'SCHEDULED' AND end_time <= now()
      ORDER BY end_time, id
      LIMIT :limit
      FOR UPDATE SKIP LOCKED
    )
    AND status = 'SCHEDULED'
    `,
    { replacements: { limit }, type: QueryTypes.UPDATE, transaction },
  );
  return rowCount;
}

/**
 * Locks the show_seats the given reservations still hold (RESERVED by one of them) FOR UPDATE,
 * ordered by show, then seat_id: inside one show that is the order a new hold locks them in, and
 * across shows it is one fixed order, so a batch (the S6-04 sweeper) cannot lock in a cycle.
 * @param {string[]} reservationIds At least one.
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Array<{ id: string, showId: string, seatId: string }>>}
 */
export function lockShowSeatsHeldBy(reservationIds, transaction) {
  return sequelize.query(
    `
    SELECT id, show_id AS "showId", seat_id AS "seatId" FROM show_seats
    WHERE reservation_id IN (:reservationIds) AND status = 'RESERVED'
    ORDER BY show_id, seat_id
    FOR UPDATE
    `,
    { replacements: { reservationIds }, type: QueryTypes.SELECT, transaction },
  );
}

/**
 * Puts locked seats RESERVED by the given reservations back on sale (AVAILABLE, no
 * reservation). The status and reservation conditions are guards: a seat that is BOOKED or held
 * by any other reservation is never touched.
 * @param {string[]} showSeatIds
 * @param {string[]} reservationIds
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Rows changed.
 */
export async function markSeatsAvailable(showSeatIds, reservationIds, transaction) {
  const [, rowCount] = await sequelize.query(
    `
    UPDATE show_seats
    SET status = 'AVAILABLE', reservation_id = NULL, updated_at = now()
    WHERE id IN (:showSeatIds) AND status = 'RESERVED' AND reservation_id IN (:reservationIds)
    `,
    { replacements: { showSeatIds, reservationIds }, type: QueryTypes.UPDATE, transaction },
  );
  return rowCount;
}

/**
 * Locks the show_seats BOOKED through a reservation FOR UPDATE in seat_id order (S9-02).
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Array<{ id: string, showId: string, seatId: string }>>}
 */
export function lockSeatsBookedBy(reservationId, transaction) {
  return sequelize.query(
    `
    SELECT id, show_id AS "showId", seat_id AS "seatId" FROM show_seats
    WHERE reservation_id = :reservationId AND status = 'BOOKED'
    ORDER BY seat_id
    FOR UPDATE
    `,
    { replacements: { reservationId }, type: QueryTypes.SELECT, transaction },
  );
}

/**
 * Puts locked seats BOOKED through the reservation back on sale (the condition is a guard).
 * @param {string[]} showSeatIds
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Rows changed.
 */
export async function releaseBookedSeats(showSeatIds, reservationId, transaction) {
  const [, rowCount] = await sequelize.query(
    `
    UPDATE show_seats
    SET status = 'AVAILABLE', reservation_id = NULL, updated_at = now()
    WHERE id IN (:showSeatIds) AND status = 'BOOKED' AND reservation_id = :reservationId
    `,
    { replacements: { showSeatIds, reservationId }, type: QueryTypes.UPDATE, transaction },
  );
  return rowCount;
}

/**
 * Seat labels of show_seats rows, for showing a reservation's seat lines. No lock.
 * @param {string[]} showSeatIds
 * @returns {Promise<Array<{ showSeatId: string, seatId: string, rowLabel: string,
 *   seatNumber: number, category: string }>>}
 */
export function findSeatLabels(showSeatIds) {
  return sequelize.query(
    `
    SELECT ss.id AS "showSeatId", ss.seat_id AS "seatId",
           st.row_label AS "rowLabel", st.seat_number AS "seatNumber", st.category
    FROM show_seats ss
    JOIN seats st ON st.id = ss.seat_id
    WHERE ss.id IN (:showSeatIds)
    `,
    { replacements: { showSeatIds }, type: QueryTypes.SELECT },
  );
}

/**
 * Shows of one screen that have not ended (any status, cancelled included), by start, with the
 * movie title and prices (S4-12 admin list). Read-only join of movies for the title, the same
 * kind of read as the customer listings. Capped at `limit`.
 * @param {string} screenId
 * @param {number} limit
 * @returns {Promise<Array<{ id: string, movieId: string, movieTitle: string, screenId: string,
 *   startTime: Date, endTime: Date, blockedUntil: Date, status: string, version: number,
 *   createdAt: Date, updatedAt: Date, prices: Array<{ category: string, pricePaise: number }> }>>}
 */
export function findUnendedShowsOfScreen(screenId, limit) {
  return sequelize.query(
    `
    SELECT s.id, s.movie_id AS "movieId", m.title AS "movieTitle", s.screen_id AS "screenId",
           s.start_time AS "startTime", s.end_time AS "endTime",
           s.blocked_until AS "blockedUntil", s.status, s.version,
           s.created_at AS "createdAt", s.updated_at AS "updatedAt",
           COALESCE(
             (SELECT json_agg(json_build_object('category', p.category,
                                                'pricePaise', p.price_paise)
                              ORDER BY p.category)
              FROM show_pricing p WHERE p.show_id = s.id),
             '[]'::json
           ) AS prices
    FROM shows s
    JOIN movies m ON m.id = s.movie_id
    WHERE s.screen_id = :screenId AND s.end_time > now()
    ORDER BY s.start_time
    LIMIT :limit
    `,
    { replacements: { screenId, limit }, type: QueryTypes.SELECT },
  );
}

/** @param {string} id */
export function findShowById(id) {
  return Show.findByPk(id);
}

/**
 * Finds a show and locks its row (SELECT ... FOR UPDATE) until the transaction ends.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findShowByIdForUpdate(id, transaction) {
  return Show.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

/**
 * Saves changes to a loaded show. Fails with ExclusionConstraintError (23P01) if new times
 * overlap another non-cancelled show of the screen.
 * @param {Show} show
 * @param {object} changes
 * @param {import('sequelize').Transaction} transaction
 */
export function updateShow(show, changes, transaction) {
  return show.update(changes, { transaction });
}

/**
 * Prices of one show.
 * @param {string} showId
 * @param {import('sequelize').Transaction} [transaction]
 */
export function findPrices(showId, transaction) {
  return ShowPrice.findAll({ where: { showId }, transaction });
}

// Customer reads (S4-08). Raw SQL joins screens and theatres for one round trip; read-only, so
// no other module's repository or model is imported. Prices come as { CATEGORY: paise }.
const PRICES_JSON = `(
  SELECT json_object_agg(p.category, p.price_paise)
  FROM show_pricing p
  WHERE p.show_id = s.id
)`;

/**
 * The local dates (each theatre's clock, 'YYYY-MM-DD', ascending) on which a movie has at least
 * one bookable show in a city, at most `limit` of them. Uses shows_movie_start_idx
 * (movie_id, start_time WHERE SCHEDULED) for the start_time > startsAfter range.
 * @param {{ movieId: string, cityId: string, startsAfter: Date, limit: number }} params
 * @returns {Promise<string[]>}
 */
export async function findBookableDatesForMovie({ movieId, cityId, startsAfter, limit }) {
  const rows = await sequelize.query(
    `
    SELECT DISTINCT to_char(s.start_time AT TIME ZONE t.timezone, 'YYYY-MM-DD') AS day
    FROM shows s
    JOIN screens sc ON sc.id = s.screen_id
    JOIN theatres t ON t.id = sc.theatre_id
    WHERE s.movie_id = :movieId
      AND s.status = 'SCHEDULED'
      AND s.start_time > :startsAfter
      AND t.city_id = :cityId
    ORDER BY day
    LIMIT :limit
    `,
    { replacements: { movieId, cityId, startsAfter, limit }, type: QueryTypes.SELECT },
  );
  return rows.map((row) => row.day);
}

/**
 * A movie's bookable shows in one city on one local date, theatre by name then start time.
 * "On date" = the start's calendar date on its theatre's clock; the UTC window around it only
 * lets shows_movie_start_idx narrow the rows first (zones run from UTC-12 to UTC+14).
 * @param {{ movieId: string, cityId: string, date: string, startsAfter: Date }} params
 *   date 'YYYY-MM-DD'; startsAfter: bookableStartsAfter(now).
 */
export function findBookableShowsForMovie({ movieId, cityId, date, startsAfter }) {
  return sequelize.query(
    `
    SELECT s.id, s.screen_id AS "screenId", sc.name AS "screenName",
           s.start_time AS "startTime", s.end_time AS "endTime",
           t.id AS "theatreId", t.name AS "theatreName", t.address AS "theatreAddress",
           t.timezone, ${PRICES_JSON} AS prices
    FROM shows s
    JOIN screens sc ON sc.id = s.screen_id
    JOIN theatres t ON t.id = sc.theatre_id
    WHERE s.movie_id = :movieId
      AND s.status = 'SCHEDULED'
      AND s.start_time > :startsAfter
      AND s.start_time >= (CAST(:date AS date) - 1)::timestamp AT TIME ZONE 'UTC'
      AND s.start_time < (CAST(:date AS date) + 2)::timestamp AT TIME ZONE 'UTC'
      AND (s.start_time AT TIME ZONE t.timezone)::date = CAST(:date AS date)
      AND t.city_id = :cityId
    ORDER BY t.name, t.id, s.start_time, s.id
    `,
    { replacements: { movieId, cityId, date, startsAfter }, type: QueryTypes.SELECT },
  );
}

/**
 * Seat map of one show (S4-09): every seat of the layout version the show's inventory was copied
 * from, disabled ones included (drawn, never sold), in drawing order. Sellable seats carry their
 * show_seats status and price snapshot; disabled seats have neither (null). The layout version is
 * taken from the show's own seats, not the screen's current one, so a later layout change cannot
 * mix two layouts. Empty if the show has no seats. Selects no holder or booking column.
 * `version` (the same on every row) is the show's event number these seats include (S10-02); it
 * must stay in this statement, so that both come from one snapshot.
 * @param {string} showId
 */
export function findSeatMap(showId) {
  return sequelize.query(
    `
    WITH layout AS (
      SELECT se.screen_id, se.layout_version
      FROM show_seats ss
      JOIN seats se ON se.id = ss.seat_id
      WHERE ss.show_id = :showId
      LIMIT 1
    )
    SELECT se.id AS "seatId", se.row_label AS "rowLabel", se.seat_number AS "seatNumber",
           se.grid_row AS "gridRow", se.grid_col AS "gridCol", se.category,
           se.is_disabled AS "isDisabled", ${EFFECTIVE_SEAT_STATUS} AS status,
           ss.price_paise AS "pricePaise",
           COALESCE((SELECT v.version FROM show_event_versions v WHERE v.show_id = :showId), 0)
             AS version
    FROM layout l
    JOIN seats se ON se.screen_id = l.screen_id AND se.layout_version = l.layout_version
    LEFT JOIN show_seats ss ON ss.show_id = :showId AND ss.seat_id = se.id
    LEFT JOIN reservations r ON r.id = ss.reservation_id
    ORDER BY se.grid_row, se.grid_col
    `,
    { replacements: { showId }, type: QueryTypes.SELECT },
  );
}

/**
 * One show with its screen, theatre and prices, any status; null if unknown.
 * @param {string} showId
 */
export async function findShowDetail(showId) {
  const [row] = await sequelize.query(
    `
    SELECT s.id, s.movie_id AS "movieId", s.status, s.start_time AS "startTime",
           s.end_time AS "endTime", s.screen_id AS "screenId", sc.name AS "screenName",
           t.id AS "theatreId", t.city_id AS "cityId", t.name AS "theatreName",
           t.address AS "theatreAddress", t.timezone, ${PRICES_JSON} AS prices
    FROM shows s
    JOIN screens sc ON sc.id = s.screen_id
    JOIN theatres t ON t.id = sc.theatre_id
    WHERE s.id = :showId
    `,
    { replacements: { showId }, type: QueryTypes.SELECT },
  );
  return row ?? null;
}
