// Public interface of the screens module (S3-03). Owns screens and their seats; shows (S4) call
// these functions and never import the screens repository or models directly.
//
// - A screen and its whole first layout are written in one transaction (one bulk INSERT for the
//   seats), so a failure leaves no half-built screen.
// - The theatre is checked by the foreign key: an unknown theatreId becomes 404
//   THEATRE_NOT_FOUND.
// - Delete takes the seats with it (CASCADE) and is refused by the database once shows reference
//   the screen (S4); deletes are audited.
// - Changing a layout (S3-04) writes a new layout_version; old seats are never changed or
//   deleted, so past shows and bookings keep their seat references (spec 12.4.14).
// - In the same transaction, shows on the screen that have not started are moved onto the new
//   layout, or the change is refused with 409 (S4-11, shows.rebuildFutureShowSeats).
import { ForeignKeyConstraintError, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as audit from '../audit/audit.service.js';
import * as theatresService from '../theatres/theatres.service.js';
// Circular with shows.service (it imports this module too): safe, because both only call each
// other's functions at request time, never while the modules load.
import * as showsService from '../shows/shows.service.js';
import * as screensRepository from './screens.repository.js';

export { SeatCategories } from './screen.model.js';

/**
 * Turns the compact row description into one seat per position.
 * Row i (from 1, front to back) gets grid_row i. Seats are numbered 1..n from the left; each
 * aisle shifts the following seats one grid column right, so numbering runs across aisles.
 * @param {Array<{ label: string, category: string, seats: number, aisleAfter: number[],
 *   disabled: number[] }>} rows Validated by layoutRowsSchema.
 * @param {{ screenId: string, layoutVersion: number }} target
 */
export function expandLayout(rows, { screenId, layoutVersion }) {
  return rows.flatMap((row, rowIndex) => {
    const aisles = new Set(row.aisleAfter);
    const disabled = new Set(row.disabled);
    const seats = [];
    let gridCol = 1;
    for (let seatNumber = 1; seatNumber <= row.seats; seatNumber += 1) {
      seats.push({
        screenId,
        layoutVersion,
        rowLabel: row.label,
        seatNumber,
        gridRow: rowIndex + 1,
        gridCol,
        category: row.category,
        isDisabled: disabled.has(seatNumber),
      });
      gridCol += aisles.has(seatNumber) ? 2 : 1;
    }
    return seats;
  });
}

function toSeat(seat) {
  return {
    id: seat.id,
    rowLabel: seat.rowLabel,
    seatNumber: seat.seatNumber,
    gridRow: seat.gridRow,
    gridCol: seat.gridCol,
    category: seat.category,
    isDisabled: seat.isDisabled,
  };
}

function toScreen(screen, capacity) {
  return {
    id: screen.id,
    theatreId: screen.theatreId,
    name: screen.name,
    layoutVersion: screen.layoutVersion,
    capacity,
    createdAt: screen.createdAt.toISOString(),
    updatedAt: screen.updatedAt.toISOString(),
  };
}

const sellableCount = (seats) => seats.filter((seat) => !seat.isDisabled).length;

/**
 * Runs fn (outside the transaction it opens) and maps constraint errors. Seat unique keys cannot
 * fail for validated input, so only the screen-name index maps to SCREEN_ALREADY_EXISTS.
 */
async function mapConstraintErrors(fn, { onForeignKey }) {
  try {
    return await fn();
  } catch (error) {
    if (
      error instanceof UniqueConstraintError &&
      error.original?.constraint === 'screens_theatre_name_uq'
    ) {
      throw new AppError({
        code: ErrorCodes.SCREEN_ALREADY_EXISTS,
        status: 409,
        message: 'A screen with this name already exists in this theatre',
        cause: error,
      });
    }
    if (error instanceof ForeignKeyConstraintError) throw onForeignKey(error);
    throw error;
  }
}

const theatreNotFound = (cause) =>
  new AppError({
    code: ErrorCodes.THEATRE_NOT_FOUND,
    status: 404,
    message: 'Theatre not found',
    cause,
  });

const screenInUse = (cause) =>
  new AppError({
    code: ErrorCodes.SCREEN_HAS_DEPENDENTS,
    status: 409,
    message: 'This screen has shows and cannot be deleted',
    cause,
  });

/**
 * Creates a screen with layout version 1.
 * @param {{ theatreId: string, name: string, rows: object[] }} params
 */
export async function createScreen({ theatreId, name, rows }) {
  const { screen, seats } = await mapConstraintErrors(
    () =>
      sequelize.transaction(async (transaction) => {
        const created = await screensRepository.createScreen({ theatreId, name }, transaction);
        const expanded = expandLayout(rows, {
          screenId: created.id,
          layoutVersion: created.layoutVersion,
        });
        const inserted = await screensRepository.insertSeats(expanded, transaction);
        return { screen: created, seats: inserted };
      }),
    { onForeignKey: theatreNotFound },
  );
  return { ...toScreen(screen, sellableCount(seats)), seats: seats.map(toSeat) };
}

/**
 * The screen with the seats of its current layout, in drawing order.
 * @param {string} screenId
 */
export async function getScreen(screenId) {
  const screen = await screensRepository.findScreenById(screenId);
  if (!screen) throw AppError.notFound('Screen not found');
  const seats = await screensRepository.findSeats(screen.id, screen.layoutVersion);
  return { ...toScreen(screen, sellableCount(seats)), seats: seats.map(toSeat) };
}

/**
 * For scheduling a show (S4-05): share-locks the screen row in the caller's transaction, so its
 * layout cannot be replaced (replaceLayout takes FOR UPDATE) until that transaction ends, and
 * returns the sellable seats of the current layout. Concurrent schedulers do not block each
 * other. 404 if the screen does not exist.
 * @param {string} screenId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ screen: { id: string, theatreId: string, layoutVersion: number },
 *   seats: Array<{ id: string, category: string }> }>}
 */
export async function lockLayoutForScheduling(screenId, transaction) {
  const screen = await screensRepository.findScreenByIdForShare(screenId, transaction);
  if (!screen) throw AppError.notFound('Screen not found');
  const seats = await screensRepository.findSeats(screen.id, screen.layoutVersion, {
    transaction,
  });
  return {
    screen: { id: screen.id, theatreId: screen.theatreId, layoutVersion: screen.layoutVersion },
    seats: seats
      .filter((seat) => !seat.isDisabled)
      .map((seat) => ({ id: seat.id, category: seat.category })),
  };
}

/**
 * Screens of a theatre with their capacity, by name. 404 if the theatre does not exist.
 * @param {string} theatreId
 */
export async function listScreens(theatreId) {
  try {
    await theatresService.getTheatre(theatreId);
  } catch (error) {
    // Same code as creating a screen in an unknown theatre.
    if (error instanceof AppError && error.code === ErrorCodes.NOT_FOUND) {
      throw theatreNotFound(error);
    }
    throw error;
  }
  const screens = await screensRepository.listByTheatreWithCapacity(theatreId);
  return screens.map((screen) => toScreen(screen, screen.capacity));
}

/**
 * @param {string} screenId
 * @param {string} name
 */
export async function renameScreen(screenId, name) {
  const screen = await mapConstraintErrors(
    () =>
      sequelize.transaction(async (transaction) => {
        const current = await screensRepository.findScreenByIdForUpdate(screenId, transaction);
        if (!current) throw AppError.notFound('Screen not found');
        return screensRepository.updateScreen(current, { name }, transaction);
      }),
    { onForeignKey: theatreNotFound },
  );
  const seats = await screensRepository.findSeats(screen.id, screen.layoutVersion);
  return toScreen(screen, sellableCount(seats));
}

/**
 * Replaces the screen's layout with a new version (current + 1). The screen row is locked, so
 * two concurrent changes get consecutive versions instead of colliding. Old versions stay.
 * Sprint 4 adds the guard here: lock the future shows' show_seats, refuse if any is held or
 * booked, otherwise rebuild them on the new layout (Sprint Plan S4-11).
 * @param {{ actorUserId: string, screenId: string, rows: object[], reason: string,
 *   requestId?: string }} params
 */
export async function replaceLayout({ actorUserId, screenId, rows, reason, requestId }) {
  return sequelize.transaction(async (transaction) => {
    const screen = await screensRepository.findScreenByIdForUpdate(screenId, transaction);
    if (!screen) throw AppError.notFound('Screen not found');

    const previousVersion = screen.layoutVersion;
    const previousSeats = await screensRepository.findSeats(screen.id, previousVersion, {
      transaction,
    });
    const layoutVersion = previousVersion + 1;
    const seats = await screensRepository.insertSeats(
      expandLayout(rows, { screenId, layoutVersion }),
      transaction,
    );
    // S4-11: upcoming shows get the new layout's seats, or the whole change is refused (409).
    const { rebuiltShows } = await showsService.rebuildFutureShowSeats(
      { screenId, seats },
      transaction,
    );
    const updated = await screensRepository.updateScreen(screen, { layoutVersion }, transaction);

    await audit.record(
      {
        actor: audit.userActor(actorUserId),
        action: audit.AuditActions.SCREEN_LAYOUT_CHANGED,
        entity: { type: audit.AuditEntities.SCREEN, id: screenId },
        before: {
          layoutVersion: previousVersion,
          seats: previousSeats.length,
          capacity: sellableCount(previousSeats),
        },
        after: {
          layoutVersion,
          seats: seats.length,
          capacity: sellableCount(seats),
          rebuiltShows,
        },
        reason,
        requestId,
      },
      { transaction },
    );
    return { ...toScreen(updated, sellableCount(seats)), seats: seats.map(toSeat) };
  });
}

/**
 * Deletes a screen that was never scheduled, with its seats.
 * @param {{ actorUserId: string, screenId: string, requestId?: string }} params
 */
export async function deleteScreen({ actorUserId, screenId, requestId }) {
  await mapConstraintErrors(
    () =>
      sequelize.transaction(async (transaction) => {
        const screen = await screensRepository.findScreenByIdForUpdate(screenId, transaction);
        if (!screen) throw AppError.notFound('Screen not found');
        const before = {
          theatreId: screen.theatreId,
          name: screen.name,
          layoutVersion: screen.layoutVersion,
        };
        await screensRepository.destroyScreen(screen, transaction);
        await audit.record(
          {
            actor: audit.userActor(actorUserId),
            action: audit.AuditActions.SCREEN_DELETED,
            entity: { type: audit.AuditEntities.SCREEN, id: screenId },
            before,
            requestId,
          },
          { transaction },
        );
      }),
    { onForeignKey: screenInUse },
  );
}
