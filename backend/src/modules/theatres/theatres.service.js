// Public interface of the theatres module (S3-02). Other modules (screens, shows) call these
// functions and never import the theatres repository or model directly.
//
// - The city is checked by the foreign key, not by a lookup in the cities module: an unknown
//   cityId fails the insert and becomes 404 CITY_NOT_FOUND.
// - Name is unique per city (any case), enforced by a unique index.
// - Delete is refused by the database while anything references the theatre (screens from
//   S3-03, staff from S11-01, ON DELETE RESTRICT); a delete is audited because the row is gone afterwards.
// - The timezone cannot change while the theatre has a non-cancelled show that has not ended
//   (S4-08, owner-approved 2026-12-18): enforced by the theatres_timezone_guard trigger
//   (SQLSTATE FB001) → 409 THEATRE_HAS_SHOWS.
import { ForeignKeyConstraintError, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as audit from '../audit/audit.service.js';
import * as theatresRepository from './theatres.repository.js';

/** SQLSTATE raised by the theatres_timezone_guard trigger (migration 20261218100000). */
const TIMEZONE_LOCKED = 'FB001';

export function toTheatre(theatre) {
  return {
    id: theatre.id,
    cityId: theatre.cityId,
    name: theatre.name,
    address: theatre.address,
    timezone: theatre.timezone,
    createdAt: theatre.createdAt.toISOString(),
    updatedAt: theatre.updatedAt.toISOString(),
  };
}

/**
 * Runs fn (outside the transaction it opens) and maps constraint errors. A foreign-key error
 * means an unknown city on create/update, but a dependent row on delete.
 */
async function mapConstraintErrors(fn, { onForeignKey }) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw new AppError({
        code: ErrorCodes.THEATRE_ALREADY_EXISTS,
        status: 409,
        message: 'A theatre with this name already exists in this city',
        cause: error,
      });
    }
    if (error instanceof ForeignKeyConstraintError) throw onForeignKey(error);
    if (error?.original?.code === TIMEZONE_LOCKED) {
      throw new AppError({
        code: ErrorCodes.THEATRE_HAS_SHOWS,
        status: 409,
        message: 'The timezone cannot change while the theatre has shows that have not ended',
        cause: error,
      });
    }
    throw error;
  }
}

const cityNotFound = (cause) =>
  new AppError({ code: ErrorCodes.CITY_NOT_FOUND, status: 404, message: 'City not found', cause });

const theatreInUse = (cause) =>
  new AppError({
    code: ErrorCodes.THEATRE_HAS_DEPENDENTS,
    status: 409,
    message: 'Delete the screens of this theatre and move its staff first',
    cause,
  });

/** @param {{ cityId: string, name: string, address: string, timezone: string }} values */
export async function createTheatre(values) {
  const theatre = await mapConstraintErrors(() => theatresRepository.create(values), {
    onForeignKey: cityNotFound,
  });
  return toTheatre(theatre);
}

/**
 * Theatres in one city, by name; unpaginated (a city has tens of theatres at most). An unknown
 * city gives an empty list.
 * @param {string} cityId
 */
export async function listTheatres(cityId) {
  const theatres = await theatresRepository.findByCity(cityId);
  return theatres.map(toTheatre);
}

/** @param {string} theatreId */
export async function getTheatre(theatreId) {
  const theatre = await theatresRepository.findById(theatreId);
  if (!theatre) throw AppError.notFound('Theatre not found');
  return toTheatre(theatre);
}

/**
 * @param {string} theatreId
 * @param {object} changes Validated partial body (at least one field).
 */
export async function updateTheatre(theatreId, changes) {
  const theatre = await mapConstraintErrors(
    () =>
      sequelize.transaction(async (transaction) => {
        const current = await theatresRepository.findByIdForUpdate(theatreId, transaction);
        if (!current) throw AppError.notFound('Theatre not found');
        return theatresRepository.update(current, changes, transaction);
      }),
    { onForeignKey: cityNotFound },
  );
  return toTheatre(theatre);
}

/**
 * Hard delete of a theatre with no screens (nothing historical can reference it then).
 * @param {{ actorUserId: string, theatreId: string, requestId?: string }} params
 */
export async function deleteTheatre({ actorUserId, theatreId, requestId }) {
  await mapConstraintErrors(
    () =>
      sequelize.transaction(async (transaction) => {
        const theatre = await theatresRepository.findByIdForUpdate(theatreId, transaction);
        if (!theatre) throw AppError.notFound('Theatre not found');
        const before = toTheatre(theatre);
        await theatresRepository.destroy(theatre, transaction);
        await audit.record(
          {
            actor: audit.userActor(actorUserId),
            action: audit.AuditActions.THEATRE_DELETED,
            entity: { type: audit.AuditEntities.THEATRE, id: theatreId },
            before,
            requestId,
          },
          { transaction },
        );
      }),
    { onForeignKey: theatreInUse },
  );
}
