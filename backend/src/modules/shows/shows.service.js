// Public interface of the shows module (S4). Other modules call these functions and never import
// the shows repository or model directly.
//
// Creating a show (S4-03):
// - The admin gives the start as wall-clock time in the theatre's IANA timezone. It is resolved
//   with Luxon; a time that does not exist (spring-forward gap) or happens twice (fall-back
//   overlap) on that day is rejected, never guessed (12.2.12).
// - end = start + movie duration, blocked_until = end + D15 buffer. Both are added as elapsed
//   minutes on the UTC instant, so a show crossing midnight or a DST change still lasts exactly
//   its running time (12.2.10). Stored as UTC timestamptz.
// - Rejected: start in the past or within the D2 cutoff (owner-approved 2026-12-17: a show
//   nobody could book is never created), start before the movie's release date in the theatre's
//   timezone (owner-approved 2026-12-17), archived movie, unknown movie or screen.
// - Prices (S4-04): exactly one per seat category the screen sells in its current layout
//   (disabled seats do not count), stored in show_pricing in the show's transaction.
// - Overlaps are left to the database (S4-02 exclusion constraint, 23P01 → 409 SHOW_OVERLAP),
//   which also settles two admins creating overlapping shows at the same time.
// - Seat inventory (S4-05): one show_seats row per sellable seat of the screen's current layout,
//   priced from the show's prices (the snapshot), all AVAILABLE. The screen row is share-locked
//   first (screens.lockLayoutForScheduling), so a layout replace waits for this transaction (and
//   the reverse): the prices are checked against, and the seats copied from, the layout that is
//   current at commit. One transaction for show, prices and seats; any failure leaves nothing.
//
// Rescheduling (S4-07): see rescheduleShow.
//
// Bookability (S4-06, spec §9 "Show lifecycle rule", D2): never stored, always derived at
// request time from status and start_time, so a late lifecycle job cannot keep booking open.
import { DateTime } from 'luxon';
import { ExclusionConstraintError } from 'sequelize';
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { bookableStartsAfter, bookingClosesAt } from '../../shared/utils/bookingCutoff.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import * as audit from '../audit/audit.service.js';
import * as moviesService from '../movies/movies.service.js';
import * as outboxService from '../outbox/outbox.service.js';
import * as screensService from '../screens/screens.service.js';
import * as theatresService from '../theatres/theatres.service.js';
import { addSeatEvent, addShowCancelledEvent } from './showEvents.js';
import * as showsRepository from './shows.repository.js';

import { ShowSeatStatus, ShowStatus, canTransitionShow } from './show.model.js';

export { ShowStatus, canTransitionShow } from './show.model.js';
export { bookingClosesAt } from '../../shared/utils/bookingCutoff.js';

const versionConflict = () =>
  new AppError({
    code: ErrorCodes.SHOW_VERSION_CONFLICT,
    status: 409,
    message: 'This show was changed by someone else; reload it and try again',
  });

const LOCAL_FORMAT = "yyyy-MM-dd'T'HH:mm";

function bodyError(details) {
  return new AppError({
    code: ErrorCodes.VALIDATION_ERROR,
    status: 400,
    message: 'Request validation failed',
    details: details.map((detail) => ({ location: 'body', ...detail })),
  });
}

const localTimeError = (message) =>
  bodyError([{ path: 'localStart', code: 'invalid_local_time', message }]);

/**
 * Prices must match the categories the screen sells: one for each, none for others.
 * @param {Record<string, number>} prices
 * @param {Array<{ category: string }>} seats Sellable seats of the current layout.
 */
function checkPrices(prices, seats) {
  const sold = new Set(seats.map((seat) => seat.category));
  const problems = [
    ...[...sold]
      .filter((category) => !(category in prices))
      .map((category) => ({
        path: `prices.${category}`,
        code: 'price_required',
        message: `This screen has ${category} seats; give their price`,
      })),
    ...Object.keys(prices)
      .filter((category) => !sold.has(category))
      .map((category) => ({
        path: `prices.${category}`,
        code: 'price_not_applicable',
        message: `This screen has no ${category} seats`,
      })),
  ];
  if (problems.length > 0) throw bodyError(problems);
}

/**
 * Resolves a theatre-local start and computes the stored times.
 * @param {{ localStart: string, timezone: string, durationMinutes: number,
 *   bufferMinutes: number }} params localStart is 'YYYY-MM-DDTHH:mm'.
 * @returns {{ start: DateTime, end: DateTime, blockedUntil: DateTime }} In the theatre zone.
 */
export function scheduleTimes({ localStart, timezone, durationMinutes, bufferMinutes }) {
  const start = DateTime.fromISO(localStart, { zone: timezone });
  if (!start.isValid) throw localTimeError('Not a real date or time');
  // Luxon moves a time inside a spring-forward gap to a later one; the round trip catches it.
  if (start.toFormat(LOCAL_FORMAT) !== localStart) {
    throw localTimeError(`This time does not exist in ${timezone} (clocks change that day)`);
  }
  if (start.getPossibleOffsets().length > 1) {
    throw localTimeError(`This time happens twice in ${timezone} (clocks change that day)`);
  }
  const end = start.plus({ minutes: durationMinutes });
  return { start, end, blockedUntil: end.plus({ minutes: bufferMinutes }) };
}

/**
 * Whether a show can be booked now (D2): SCHEDULED and now strictly before bookingClosesAt; at
 * the exact closing instant it is no longer bookable. Seat-selling code checks this at request
 * time, never a stored flag.
 * @param {{ status: string, startTime: Date | DateTime }} show
 * @param {DateTime} [now]
 */
export function isBookable(show, now = DateTime.now()) {
  return show.status === ShowStatus.SCHEDULED && now < bookingClosesAt(show.startTime);
}

/** API shape: UTC instants plus the same times on the theatre's clock, and prices by category. */
function toShow(show, { theatreId, timezone, prices }) {
  const local = (date) => DateTime.fromJSDate(date, { zone: timezone }).toFormat(LOCAL_FORMAT);
  return {
    id: show.id,
    movieId: show.movieId,
    screenId: show.screenId,
    theatreId,
    timezone,
    startTime: show.startTime.toISOString(),
    endTime: show.endTime.toISOString(),
    blockedUntil: show.blockedUntil.toISOString(),
    localStart: local(show.startTime),
    localEnd: local(show.endTime),
    status: show.status,
    version: show.version,
    prices: Object.fromEntries(prices.map((price) => [price.category, price.pricePaise])),
    createdAt: show.createdAt.toISOString(),
    updatedAt: show.updatedAt.toISOString(),
  };
}

const movieNotFound = (cause) =>
  new AppError({
    code: ErrorCodes.MOVIE_NOT_FOUND,
    status: 404,
    message: 'Movie not found',
    cause,
  });

const screenNotFound = (cause) =>
  new AppError({
    code: ErrorCodes.SCREEN_NOT_FOUND,
    status: 404,
    message: 'Screen not found',
    cause,
  });

const showNotFound = () =>
  new AppError({ code: ErrorCodes.SHOW_NOT_FOUND, status: 404, message: 'Show not found' });

/** 23P01 from shows_screen_no_overlap_excl (S4-02). */
const overlapError = (cause) =>
  new AppError({
    code: ErrorCodes.SHOW_OVERLAP,
    status: 409,
    message: `The screen is busy then (shows need a ${env.SHOW_CLEANING_BUFFER_MINUTES}-minute gap)`,
    cause,
  });

/** Turns another module's plain 404 into this request's specific code. */
async function orNotFound(promise, toError) {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof AppError && error.code === ErrorCodes.NOT_FOUND) throw toError(error);
    throw error;
  }
}

function checkSchedule({ movie, start, now }) {
  if (movie.archivedAt) {
    throw new AppError({
      code: ErrorCodes.MOVIE_ARCHIVED,
      status: 409,
      message: 'Archived movies cannot be scheduled',
    });
  }
  // Never create a show nobody could book (owner-approved 2026-12-17): the same rule as booking.
  if (!isBookable({ status: ShowStatus.SCHEDULED, startTime: start }, now)) {
    throw new AppError({
      code: ErrorCodes.SHOW_START_TOO_SOON,
      status: 409,
      message: `A show must start at least ${env.BOOKING_CUTOFF_MINUTES} minutes from now`,
    });
  }
  // Release date is a calendar date; compare it with the show's date on the theatre's clock.
  if (start.toISODate() < movie.releaseDate) {
    throw new AppError({
      code: ErrorCodes.SHOW_BEFORE_RELEASE,
      status: 409,
      message: `This movie releases on ${movie.releaseDate}; shows must start on or after it`,
    });
  }
}

/**
 * Creates a SCHEDULED show with its prices and seat inventory, in one transaction.
 * @param {{ movieId: string, screenId: string, localStart: string,
 *   prices: Record<string, number> }} params Prices in paise by seat category.
 * @param {{ now?: DateTime }} [options] Injected clock.
 */
export async function createShow(
  { movieId, screenId, localStart, prices },
  { now = DateTime.now() } = {},
) {
  // The movie is read before the transaction; an archive racing this request is harmless (the
  // show stays listed only while the movie is not archived, S4-08).
  const movie = await orNotFound(moviesService.getMovieForAdmin(movieId), movieNotFound);

  try {
    return await sequelize.transaction(async (transaction) => {
      const { screen, seats } = await orNotFound(
        screensService.lockLayoutForScheduling(screenId, transaction),
        screenNotFound,
      );
      // No lock needed: a theatre with screens cannot be deleted.
      const theatre = await theatresService.getTheatre(screen.theatreId);
      checkPrices(prices, seats);

      const { start, end, blockedUntil } = scheduleTimes({
        localStart,
        timezone: theatre.timezone,
        durationMinutes: movie.durationMinutes,
        bufferMinutes: env.SHOW_CLEANING_BUFFER_MINUTES,
      });
      checkSchedule({ movie, start, now });

      const show = await showsRepository.create(
        {
          movieId,
          screenId,
          startTime: start.toJSDate(),
          endTime: end.toJSDate(),
          blockedUntil: blockedUntil.toJSDate(),
        },
        transaction,
      );
      const savedPrices = await showsRepository.insertPrices(show.id, prices, transaction);
      await showsRepository.insertShowSeats(
        seats.map((seat) => ({
          showId: show.id,
          seatId: seat.id,
          pricePaise: prices[seat.category],
        })),
        transaction,
      );
      return toShow(show, {
        theatreId: theatre.id,
        timezone: theatre.timezone,
        prices: savedPrices,
      });
    });
  } catch (error) {
    if (error instanceof ExclusionConstraintError) throw overlapError(error);
    throw error;
  }
}

/**
 * Moves a SCHEDULED show to a new start on the same screen (S4-07; 12.2.6, 12.7 "two admins
 * edit the same show"). Only the start changes: movie, screen, prices and seats stay.
 * - `version` is the one the admin last read; a different current version → 409
 *   SHOW_VERSION_CONFLICT, nothing changes. The show row is locked FOR UPDATE, so two
 *   concurrent edits with the same version cannot both pass: the second waits, then sees the
 *   bumped version.
 * - Only a show still open for booking (isBookable) can be moved, else 409 SHOW_NOT_EDITABLE.
 * - The new start obeys the creation rules (cutoff, release date, archived movie); end and
 *   blocked_until are recomputed; overlaps are rechecked by the exclusion constraint (the
 *   show's own old slot does not count) → 409 SHOW_OVERLAP.
 * - version + 1 and an audit row (reason required) in the same transaction, and when the start
 *   really changed the outbox event that notifies the customers with a booking (S10-06).
 * @param {{ actorUserId: string, showId: string, version: number, localStart: string,
 *   reason: string, requestId?: string }} params
 * @param {{ now?: DateTime }} [options] Injected clock.
 */
export async function rescheduleShow(
  { actorUserId, showId, version, localStart, reason, requestId },
  { now = DateTime.now() } = {},
) {
  // Movie and screen never change on a show, so they are read before the transaction; the
  // version check inside it catches any change to the show itself.
  const current = await showsRepository.findShowById(showId);
  if (!current) throw showNotFound();
  const [movie, screen] = await Promise.all([
    moviesService.getMovieForAdmin(current.movieId),
    screensService.getScreen(current.screenId),
  ]);
  const theatre = await theatresService.getTheatre(screen.theatreId);

  try {
    return await sequelize.transaction(async (transaction) => {
      const show = await showsRepository.findShowByIdForUpdate(showId, transaction);
      if (!show) throw showNotFound();
      if (show.version !== version) throw versionConflict();
      if (!isBookable(show, now)) {
        throw new AppError({
          code: ErrorCodes.SHOW_NOT_EDITABLE,
          status: 409,
          message: 'Only a scheduled show that is still open for booking can be rescheduled',
        });
      }

      const { start, end, blockedUntil } = scheduleTimes({
        localStart,
        timezone: theatre.timezone,
        durationMinutes: movie.durationMinutes,
        bufferMinutes: env.SHOW_CLEANING_BUFFER_MINUTES,
      });
      checkSchedule({ movie, start, now });

      const times = (row) => ({
        startTime: row.startTime.toISOString(),
        endTime: row.endTime.toISOString(),
        blockedUntil: row.blockedUntil.toISOString(),
        version: row.version,
      });
      const before = times(show);
      const updated = await showsRepository.updateShow(
        show,
        {
          startTime: start.toJSDate(),
          endTime: end.toJSDate(),
          blockedUntil: blockedUntil.toJSDate(),
          version: show.version + 1,
        },
        transaction,
      );
      await audit.record(
        {
          actor: audit.userActor(actorUserId),
          action: audit.AuditActions.SHOW_RESCHEDULED,
          entity: { type: audit.AuditEntities.SHOW, id: showId },
          before,
          after: times(updated),
          reason,
          requestId,
        },
        { transaction },
      );
      if (before.startTime !== updated.startTime.toISOString()) {
        await outboxService.addEvent(
          {
            aggregateType: 'show',
            aggregateId: showId,
            eventType: outboxService.OutboxEventType.SHOW_RESCHEDULED,
            payload: {
              showId,
              showVersion: updated.version,
              previousStartTime: before.startTime,
              startTime: updated.startTime.toISOString(),
              // Bookings made before this instant saw the old time. Read under the show lock,
              // which a booking confirmation needs too.
              rescheduledAt: await showsRepository.readClock(transaction),
            },
          },
          transaction,
        );
      }
      const prices = await showsRepository.findPrices(showId, transaction);
      return toShow(updated, { theatreId: theatre.id, timezone: theatre.timezone, prices });
    });
  } catch (error) {
    if (error instanceof ExclusionConstraintError) throw overlapError(error);
    throw error;
  }
}

/**
 * Admin cancellation (S9-05; spec §11.1, 12.5.3; D10). One short transaction: the show is
 * CANCELLED (final), version + 1, with an audit row (reason required) and outbox
 * `show:cancelled`. The FOR UPDATE lock waits for holds and confirmations in progress (FOR SHARE);
 * from the commit on neither is possible and the screen's slot is free. Its holds and bookings are
 * ended and refunded in the worker (bookings/showCancellation.js), however many there are.
 * - Already cancelled → returned as it is, nothing written, so a repeated request is safe.
 * - Changed since the admin read it → 409 SHOW_VERSION_CONFLICT.
 * - Started, or COMPLETED → 409 SHOW_NOT_CANCELLABLE. The booking cutoff does not matter.
 * @param {{ actorUserId: string, showId: string, version: number, reason: string,
 *   requestId?: string }} params
 * @param {{ now?: () => DateTime }} [options] Injected clock, read once the lock is held.
 */
export async function cancelShow(
  { actorUserId, showId, version, reason, requestId },
  { now = DateTime.now } = {},
) {
  const { show, prices } = await withLockRetry(
    () =>
      sequelize.transaction(async (transaction) => {
        await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
        const current = await showsRepository.findShowByIdForUpdate(showId, transaction);
        if (!current) throw showNotFound();
        const currentPrices = await showsRepository.findPrices(showId, transaction);
        if (current.status === ShowStatus.CANCELLED) {
          return { show: current, prices: currentPrices };
        }
        if (current.version !== version) throw versionConflict();
        const started = DateTime.fromJSDate(current.startTime) <= now();
        if (started || !canTransitionShow(current.status, ShowStatus.CANCELLED)) {
          throw new AppError({
            code: ErrorCodes.SHOW_NOT_CANCELLABLE,
            status: 409,
            message: 'Only a scheduled show that has not started can be cancelled',
          });
        }
        const before = { status: current.status, version: current.version };
        const updated = await showsRepository.updateShow(
          current,
          { status: ShowStatus.CANCELLED, version: current.version + 1 },
          transaction,
        );
        const after = { status: updated.status, version: updated.version };
        await audit.record(
          {
            actor: audit.userActor(actorUserId),
            action: audit.AuditActions.SHOW_CANCELLED,
            entity: { type: audit.AuditEntities.SHOW, id: showId },
            before,
            after,
            reason,
            requestId,
          },
          { transaction },
        );
        await addShowCancelledEvent(updated, transaction);
        return { show: updated, prices: currentPrices };
      }),
    {
      label: 'shows:cancel',
      retries: env.DB_LOCK_RETRY_MAX,
      baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
    },
  );
  const screen = await screensService.getScreen(show.screenId);
  const theatre = await theatresService.getTheatre(screen.theatreId);
  return toShow(show, { theatreId: theatre.id, timezone: theatre.timezone, prices });
}

/** Most shows listed by listShowsOfScreen (weeks of shows on one screen). */
const ADMIN_SHOWS_LIMIT = 200;

/**
 * Admin list of one screen's shows that have not ended (S4-12), any status, by start, up to
 * ADMIN_SHOWS_LIMIT. Each is the admin show shape (with `version`, needed to reschedule) plus
 * the movie title and `bookable` (computed now; only bookable shows can be rescheduled).
 * Unknown screen → 404 SCREEN_NOT_FOUND.
 * @param {{ screenId: string }} params
 * @param {{ now?: DateTime }} [options] Injected clock.
 */
export async function listShowsOfScreen({ screenId }, { now = DateTime.now() } = {}) {
  const screen = await orNotFound(screensService.getScreen(screenId), screenNotFound);
  const theatre = await theatresService.getTheatre(screen.theatreId);
  const rows = await showsRepository.findUnendedShowsOfScreen(screenId, ADMIN_SHOWS_LIMIT);
  return rows.map((row) => ({
    ...toShow(row, { theatreId: theatre.id, timezone: theatre.timezone, prices: row.prices }),
    movieTitle: row.movieTitle,
    bookable: isBookable(row, now),
  }));
}

/** Customer shape of one show time: UTC instants, the same on the theatre clock, prices. */
function toListedShow(row) {
  const local = (date) => DateTime.fromJSDate(date, { zone: row.timezone }).toFormat(LOCAL_FORMAT);
  return {
    id: row.id,
    screen: { id: row.screenId, name: row.screenName },
    startTime: row.startTime.toISOString(),
    endTime: row.endTime.toISOString(),
    localStart: local(row.startTime),
    localEnd: local(row.endTime),
    bookingClosesAt: bookingClosesAt(row.startTime).toISO(),
    prices: row.prices ?? {},
  };
}

/** Most upcoming show dates listed by listShowsForMovie (two weeks of daily shows). */
const SHOWTIME_DATES_LIMIT = 14;

/**
 * Customer showtimes (S4-08): a movie's bookable shows in one city on one date, grouped by
 * theatre (by name), shows by start. Only bookable shows (SCHEDULED, before the D2 cutoff, at
 * request time). `date` is a calendar date on each theatre's own clock. `dates` lists the
 * next SHOWTIME_DATES_LIMIT local dates that have bookable shows, so the client can offer them;
 * without `date` the first of them is used (today in CATALOGUE_TIMEZONE if there are none).
 * Unknown or archived movie → 404 MOVIE_NOT_FOUND; an unknown city or a day with no shows gives
 * an empty list. Not cached: the answer changes as cutoffs pass.
 * @param {{ movieId: string, cityId: string, date?: string }} params
 * @param {{ now?: DateTime }} [options] Injected clock.
 */
export async function listShowsForMovie({ movieId, cityId, date }, { now = DateTime.now() } = {}) {
  await orNotFound(moviesService.getPublicMovie(movieId), movieNotFound);
  const startsAfter = bookableStartsAfter(now);
  const dates = await showsRepository.findBookableDatesForMovie({
    movieId,
    cityId,
    startsAfter,
    limit: SHOWTIME_DATES_LIMIT,
  });
  const day = date ?? dates[0] ?? moviesService.catalogueToday(now);
  const rows = await showsRepository.findBookableShowsForMovie({
    movieId,
    cityId,
    date: day,
    startsAfter,
  });

  const theatres = [];
  for (const row of rows) {
    let group = theatres.at(-1);
    if (group?.id !== row.theatreId) {
      group = {
        id: row.theatreId,
        name: row.theatreName,
        address: row.theatreAddress,
        timezone: row.timezone,
        shows: [],
      };
      theatres.push(group);
    }
    group.shows.push(toListedShow(row));
  }
  return { movieId, cityId, date: day, dates, theatres };
}

/**
 * Customer view of one show (S4-08), any status, with `bookable` computed now. A show whose
 * movie is archived is reported as not found, like the movie itself (12.1.4).
 * `convenienceFeePaisePerTicket` (D9) lets the client show the full price before payment; what is
 * charged is computed again when the payment is created.
 * @param {string} showId
 * @param {{ now?: DateTime }} [options] Injected clock.
 */
export async function getPublicShow(showId, { now = DateTime.now() } = {}) {
  const row = await showsRepository.findShowDetail(showId);
  if (!row) throw showNotFound();
  const movie = await orNotFound(moviesService.getPublicMovie(row.movieId), showNotFound);
  const { screen, ...times } = toListedShow(row);
  return {
    id: row.id,
    status: row.status,
    bookable: isBookable(row, now),
    ...times,
    convenienceFeePaisePerTicket: env.CONVENIENCE_FEE_PAISE_PER_TICKET,
    timezone: row.timezone,
    movie,
    theatre: {
      id: row.theatreId,
      cityId: row.cityId,
      name: row.theatreName,
      address: row.theatreAddress,
    },
    screen,
  };
}

/**
 * The show facts a booking summary needs (S8-09), any status. Unlike getPublicShow, a show whose
 * movie was archived since is still described: its bookings stay valid.
 * @param {string} showId
 */
export async function describeShow(showId) {
  const row = await showsRepository.findShowDetail(showId);
  if (!row) throw showNotFound();
  const movie = await orNotFound(moviesService.getMovieForAdmin(row.movieId), showNotFound);
  const { localStart, localEnd, startTime } = toListedShow(row);
  return {
    id: row.id,
    status: row.status,
    startTime,
    localStart,
    localEnd,
    timezone: row.timezone,
    movie: { id: movie.id, title: movie.title },
    theatre: { id: row.theatreId, name: row.theatreName, address: row.theatreAddress },
    screen: { id: row.screenId, name: row.screenName },
  };
}

/**
 * Layout-change guard (S4-11), called by screens.replaceLayout inside its transaction after it
 * locked the screen row FOR UPDATE and inserted the new layout's seats. For every show on the
 * screen that is not cancelled and has not started:
 * - the show rows, then their show_seats (by show, seat_id) are locked FOR UPDATE;
 * - any seat RESERVED or BOOKED → 409 LAYOUT_HAS_ACTIVE_SEATS;
 * - a sellable category of the new layout with no price on a show → 409 SHOW_PRICE_MISSING
 *   (owner-approved 2026-12-21: prices are set at creation and never invented here);
 * - otherwise each show's show_seats are replaced by the new layout's sellable seats, priced
 *   from that show's own prices. A price whose category the new layout no longer sells stays
 *   in show_pricing, unused.
 * Any error rolls back the caller's whole transaction, so the layout does not change either.
 * Started, past and cancelled shows keep their seats.
 * @param {{ screenId: string, seats: Array<{ id: string, category: string,
 *   isDisabled: boolean }> }} params All seats of the new layout.
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ rebuiltShows: number }>}
 */
export async function rebuildFutureShowSeats({ screenId, seats }, transaction) {
  const showIds = await showsRepository.lockFutureShowsOnScreen(screenId, transaction);
  if (showIds.length === 0) return { rebuiltShows: 0 };

  const active = await showsRepository.lockShowSeatsOfShows(showIds, transaction);
  if (active.length > 0) {
    throw new AppError({
      code: ErrorCodes.LAYOUT_HAS_ACTIVE_SEATS,
      status: 409,
      message: 'Upcoming shows on this screen have held or booked seats',
      details: { showIds: [...new Set(active.map((row) => row.showId))] },
    });
  }

  const sellable = seats.filter((seat) => !seat.isDisabled);
  const categories = [...new Set(sellable.map((seat) => seat.category))];
  const pricesByShow = new Map(showIds.map((id) => [id, {}]));
  for (const price of await showsRepository.findPricesOfShows(showIds, transaction)) {
    pricesByShow.get(price.showId)[price.category] = price.pricePaise;
  }
  const missing = showIds
    .map((showId) => ({
      showId,
      categories: categories.filter((category) => !(category in pricesByShow.get(showId))),
    }))
    .filter((show) => show.categories.length > 0);
  if (missing.length > 0) {
    throw new AppError({
      code: ErrorCodes.SHOW_PRICE_MISSING,
      status: 409,
      message: 'Upcoming shows on this screen have no price for a seat category of the new layout',
      details: { shows: missing },
    });
  }

  await showsRepository.deleteShowSeatsOfShows(showIds, transaction);
  for (const showId of showIds) {
    const prices = pricesByShow.get(showId);
    await showsRepository.insertShowSeats(
      sellable.map((seat) => ({ showId, seatId: seat.id, pricePaise: prices[seat.category] })),
      transaction,
    );
  }
  return { rebuiltShows: showIds.length };
}

/**
 * Customer seat map (S4-09): the show's seats in drawing order with their status
 * (AVAILABLE / RESERVED / BOOKED from show_seats; DISABLED for layout seats that are never
 * sold) and price snapshot in paise. Never says who holds or booked a seat. Read from
 * PostgreSQL, not cached. Same 404s as getPublicShow (unknown show, archived movie).
 * A RESERVED seat whose ACTIVE reservation has passed expires_at is reported AVAILABLE, even
 * before the sweeper runs (S5-08, R2).
 * `version` is the show's event number this map includes (S10-02): an event with a higher one is
 * newer than the map, any other is already in it.
 * @param {string} showId
 * @param {{ now?: DateTime }} [options] Injected clock.
 */
export async function getSeatMap(showId, { now = DateTime.now() } = {}) {
  const row = await showsRepository.findShowDetail(showId);
  if (!row) throw showNotFound();
  await orNotFound(moviesService.getPublicMovie(row.movieId), showNotFound);
  const seats = await showsRepository.findSeatMap(showId);
  return {
    showId: row.id,
    bookable: isBookable(row, now),
    version: seats[0]?.version ?? 0,
    seats: seats.map((seat) => ({
      seatId: seat.seatId,
      rowLabel: seat.rowLabel,
      seatNumber: seat.seatNumber,
      gridRow: seat.gridRow,
      gridCol: seat.gridCol,
      category: seat.category,
      status: seat.isDisabled ? 'DISABLED' : seat.status,
      pricePaise: seat.isDisabled ? null : seat.pricePaise,
    })),
  };
}

// Seat claims for reservations (S5-03, R2, CLAUDE.md §4.2). The reservations service calls these
// inside its own short transaction, in this order: show, then seats, then the claim. Lock order
// (show row, then show_seats by seat_id) matches reschedule and the layout rebuild.
// Every function that changes seats also writes the event about it (S10-02, showEvents.js).

/**
 * Locks the show FOR SHARE and checks it can take a new hold now: it exists and its movie is not
 * archived (else 404 SHOW_NOT_FOUND, like the public reads), and it is bookable (S4-06: SCHEDULED
 * and before the D2 cutoff; else 409 SHOW_NOT_BOOKABLE). Cancelled and completed shows are not
 * bookable.
 * @param {string} showId
 * @param {import('sequelize').Transaction} transaction
 * @param {{ now?: DateTime }} [options] Injected clock.
 * @returns {Promise<{ id: string, status: string, startTime: Date }>}
 */
export async function lockShowForReservation(showId, transaction, { now = DateTime.now() } = {}) {
  const show = await showsRepository.lockShowForShare(showId, transaction);
  if (!show || show.movieArchived) throw showNotFound();
  if (!isBookable(show, now)) {
    throw new AppError({
      code: ErrorCodes.SHOW_NOT_BOOKABLE,
      status: 409,
      message: 'Booking is closed for this show',
    });
  }
  return show;
}

/**
 * Locks the requested seats of a show FOR UPDATE in seat_id order and checks every one can be
 * held: each must be a sellable seat of this show (else 404 SEAT_NOT_FOUND, details.seatIds)
 * and AVAILABLE (else 409 SEATS_UNAVAILABLE, details.seatIds). All or nothing: one bad seat
 * fails the whole request. A seat RESERVED by a hold past its expiry counts as AVAILABLE and is
 * taken over (S5-08; see showsRepository.markSeatsReserved).
 * @param {string} showId
 * @param {string[]} seatIds Distinct physical seat ids.
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Array<{ showSeatId: string, seatId: string, pricePaise: number,
 *   rowLabel: string, seatNumber: number, category: string }>>} In seat_id order.
 */
export async function lockSeatsForReservation(showId, seatIds, transaction) {
  const rows = await showsRepository.lockShowSeatsForClaim(showId, seatIds, transaction);
  const found = new Set(rows.map((row) => row.seatId));
  const missing = seatIds.filter((seatId) => !found.has(seatId));
  if (missing.length > 0) {
    throw new AppError({
      code: ErrorCodes.SEAT_NOT_FOUND,
      status: 404,
      message: 'Some seats are not on sale for this show',
      details: { seatIds: missing },
    });
  }
  const taken = rows.filter((row) => row.status !== ShowSeatStatus.AVAILABLE);
  if (taken.length > 0) {
    throw new AppError({
      code: ErrorCodes.SEATS_UNAVAILABLE,
      status: 409,
      message: 'Some seats are no longer available',
      details: { seatIds: taken.map((row) => row.seatId) },
    });
  }
  return rows.map(({ status: _status, ...seat }) => seat);
}

/**
 * Marks seats locked and checked by lockSeatsForReservation as RESERVED by the reservation.
 * @param {{ showId: string, reservationId: string,
 *   seats: Array<{ showSeatId: string, seatId: string }> }} params
 * @param {import('sequelize').Transaction} transaction
 */
export async function claimSeatsForReservation({ showId, reservationId, seats }, transaction) {
  const showSeatIds = seats.map((seat) => seat.showSeatId);
  const changed = await showsRepository.markSeatsReserved(showSeatIds, reservationId, transaction);
  // Cannot happen while the rows stay locked; if it does, roll back rather than hold part.
  if (changed !== showSeatIds.length) {
    throw new Error(`Seat claim changed ${changed} of ${showSeatIds.length} locked seats`);
  }
  await addSeatEvent(
    { showId, seatIds: seats.map((seat) => seat.seatId), status: ShowSeatStatus.RESERVED },
    transaction,
  );
}

/**
 * Locks the seats a reservation still holds (RESERVED by it) FOR UPDATE in seat_id order, with
 * their labels (S8-02). Seats released or taken over by a newer hold are not returned; the
 * caller compares with the reservation's seat lines.
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<Array<{ showSeatId: string, seatId: string, rowLabel: string,
 *   seatNumber: number, category: string }>>}
 */
export function lockSeatsHeldByReservation(reservationId, transaction) {
  return showsRepository.lockLabelledSeatsHeldBy(reservationId, transaction);
}

/**
 * Marks seats locked by lockSeatsHeldByReservation BOOKED; they keep the reservation id (R2).
 * @param {{ showId: string, reservationId: string,
 *   seats: Array<{ showSeatId: string, seatId: string }> }} params
 * @param {import('sequelize').Transaction} transaction
 */
export async function bookSeatsOfReservation({ showId, reservationId, seats }, transaction) {
  const showSeatIds = seats.map((seat) => seat.showSeatId);
  const changed = await showsRepository.markSeatsBooked(showSeatIds, reservationId, transaction);
  // Cannot happen while the rows stay locked; if it does, roll back rather than book part.
  if (changed !== showSeatIds.length) {
    throw new Error(`Seat booking changed ${changed} of ${showSeatIds.length} locked seats`);
  }
  await addSeatEvent(
    { showId, seatIds: seats.map((seat) => seat.seatId), status: ShowSeatStatus.BOOKED },
    transaction,
  );
}

/**
 * For a booking confirmation (S8-02) or cancellation (S9-02): locks the show FOR SHARE, so it
 * cannot be cancelled, rescheduled or get a new layout meanwhile, and returns it in any status.
 * The booking cutoff and an archived movie do not matter here: they stop new holds only.
 * @param {string} showId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, status: string, startTime: Date }>}
 */
export async function lockShow(showId, transaction) {
  const show = await showsRepository.lockShowForShare(showId, transaction);
  if (!show) throw showNotFound();
  return show;
}

/**
 * Puts the seats BOOKED through a reservation back on sale (S9-02): locks them FOR UPDATE in
 * seat_id order, then sets them AVAILABLE with no reservation. The caller has locked the booking
 * and then the show, and cancels the booking's seat lines in the same transaction.
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<string[]>} Physical seat ids released.
 */
export async function releaseBookedSeats(reservationId, transaction) {
  const seats = await showsRepository.lockSeatsBookedBy(reservationId, transaction);
  if (seats.length === 0) return [];
  const changed = await showsRepository.releaseBookedSeats(
    seats.map((seat) => seat.id),
    reservationId,
    transaction,
  );
  // Cannot happen while the rows stay locked; if it does, roll back rather than release part.
  if (changed !== seats.length) {
    throw new Error(`Seat release changed ${changed} of ${seats.length} booked seats`);
  }
  const seatIds = seats.map((seat) => seat.seatId);
  await addSeatEvent(
    { showId: seats[0].showId, seatIds, status: ShowSeatStatus.AVAILABLE },
    transaction,
  );
  return seatIds;
}

/**
 * Puts every seat a reservation still holds back on sale (S5-07): locks them FOR UPDATE in
 * seat_id order, then sets them AVAILABLE with no reservation. Seats already released or BOOKED
 * are left alone. Runs in the caller's transaction, after it has locked the reservation row.
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Seats released.
 */
export function releaseSeatsOfReservation(reservationId, transaction) {
  return releaseSeatsOfReservations([reservationId], transaction);
}

/**
 * releaseSeatsOfReservation for many reservations at once (S6-04 sweeper): every seat still
 * RESERVED by one of them is locked FOR UPDATE (show, then seat_id order) and put back on sale.
 * A seat a newer hold took over (S5-08) carries that hold's id and is not touched.
 * @param {string[]} reservationIds
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Seats released.
 */
export async function releaseSeatsOfReservations(reservationIds, transaction) {
  if (reservationIds.length === 0) return 0;
  const rows = await showsRepository.lockShowSeatsHeldBy(reservationIds, transaction);
  if (rows.length === 0) return 0;
  const showSeatIds = rows.map((row) => row.id);
  const changed = await showsRepository.markSeatsAvailable(
    showSeatIds,
    reservationIds,
    transaction,
  );
  // Cannot happen while the rows stay locked; if it does, roll back rather than release part.
  if (changed !== showSeatIds.length) {
    throw new Error(`Seat release changed ${changed} of ${showSeatIds.length} locked seats`);
  }
  // One event per show, in the order of the rows (show id), so two batches cannot deadlock.
  const seatIdsByShow = new Map();
  for (const { showId, seatId } of rows) {
    if (!seatIdsByShow.has(showId)) seatIdsByShow.set(showId, []);
    seatIdsByShow.get(showId).push(seatId);
  }
  for (const [showId, seatIds] of seatIdsByShow) {
    await addSeatEvent({ showId, seatIds, status: ShowSeatStatus.AVAILABLE }, transaction);
  }
  return changed;
}

/**
 * Seat labels (physical seat id, row, number, category) of show_seats rows, keyed by show seat
 * id. Unknown ids are absent from the map.
 * @param {string[]} showSeatIds
 * @returns {Promise<Map<string, { seatId: string, rowLabel: string, seatNumber: number,
 *   category: string }>>}
 */
export async function describeShowSeats(showSeatIds) {
  if (showSeatIds.length === 0) return new Map();
  const rows = await showsRepository.findSeatLabels(showSeatIds);
  return new Map(rows.map(({ showSeatId, ...seat }) => [showSeatId, seat]));
}

// Shows completed per transaction by completeEndedShows; a full batch means look again.
const COMPLETION_BATCH_SIZE = 500;
const COMPLETION_MAX_BATCHES = 20;

/**
 * Show lifecycle job (S6-05; spec §9 "Show lifecycle rule", §11.1): every SCHEDULED show whose
 * end_time has passed (database clock) becomes COMPLETED; it is never deleted. Batches of 500,
 * each one short transaction with the S5-06 lock timeout and retries, at most 20 per run (the
 * next run continues). A show locked by someone else is skipped (SKIP LOCKED) and taken next
 * time; in practice nothing else locks an ended show (reschedule, reservations and the layout
 * rebuild only touch shows that have not started). Idempotent: a COMPLETED show is not selected
 * again. CANCELLED shows stay CANCELLED (final). show_seats are not touched: a seat left
 * RESERVED by an expired hold is released by the reservation sweeper (S6-04), and BOOKED seats
 * stay as the record of the booking. Not audited: a routine system change (CLAUDE.md §4.10 audits
 * admin overrides, cancellations and reschedules).
 * @returns {Promise<{ completed: number, batches: number }>}
 */
export async function completeEndedShows() {
  if (!canTransitionShow(ShowStatus.SCHEDULED, ShowStatus.COMPLETED)) {
    throw new Error('Show state machine does not allow SCHEDULED → COMPLETED');
  }
  const totals = { completed: 0, batches: 0 };
  while (totals.batches < COMPLETION_MAX_BATCHES) {
    const completed = await withLockRetry(
      () =>
        sequelize.transaction(async (transaction) => {
          await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
          return showsRepository.completeEndedShows(COMPLETION_BATCH_SIZE, transaction);
        }),
      {
        label: 'shows:complete',
        retries: env.DB_LOCK_RETRY_MAX,
        baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
      },
    );
    totals.batches += 1;
    totals.completed += completed;
    if (completed < COMPLETION_BATCH_SIZE) break;
  }
  return totals;
}
