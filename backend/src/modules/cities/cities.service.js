// Public interface of the cities module (S3-02, R9). Theatres reference cities through a
// foreign key; this module never needs to know about theatres beyond that constraint.
//
// - Duplicates (same name in the same state, any case) are caught by the unique index.
// - Delete is refused by the database (theatres.city_id ON DELETE RESTRICT) while any theatre
//   is in the city; a delete is audited because the row is gone afterwards.
// - The public list is cached (S3-06); every committed write invalidates it.
import { ForeignKeyConstraintError, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../../config/database.js';
import * as catalogueCache from '../../shared/cache/catalogueCache.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import * as audit from '../audit/audit.service.js';
import * as citiesRepository from './cities.repository.js';

export function toCity(city) {
  return { id: city.id, name: city.name, state: city.state };
}

/** Runs fn outside any transaction it opened, mapping constraint errors to client errors. */
async function mapConstraintErrors(fn) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw new AppError({
        code: ErrorCodes.CITY_ALREADY_EXISTS,
        status: 409,
        message: 'A city with this name already exists in this state',
        cause: error,
      });
    }
    if (error instanceof ForeignKeyConstraintError) {
      throw new AppError({
        code: ErrorCodes.CITY_HAS_THEATRES,
        status: 409,
        message: 'Delete or move the theatres in this city first',
        cause: error,
      });
    }
    throw error;
  }
}

const invalidatePublicCache = () =>
  catalogueCache.invalidate(catalogueCache.CacheNamespaces.CITIES);

export function listCities() {
  return catalogueCache.readThrough({
    namespace: catalogueCache.CacheNamespaces.CITIES,
    key: 'list',
    load: async () => (await citiesRepository.findAll()).map(toCity),
  });
}

/** @param {{ name: string, state: string }} values */
export async function createCity(values) {
  const city = await mapConstraintErrors(() => citiesRepository.create(values));
  await invalidatePublicCache();
  return toCity(city);
}

/**
 * @param {string} cityId
 * @param {{ name?: string, state?: string }} changes At least one field.
 */
export async function updateCity(cityId, changes) {
  const city = await mapConstraintErrors(() =>
    sequelize.transaction(async (transaction) => {
      const current = await citiesRepository.findByIdForUpdate(cityId, transaction);
      if (!current) throw AppError.notFound('City not found');
      return citiesRepository.update(current, changes, transaction);
    }),
  );
  await invalidatePublicCache();
  return toCity(city);
}

/**
 * Hard delete of a city with no theatres (nothing historical can reference it then).
 * @param {{ actorUserId: string, cityId: string, requestId?: string }} params
 */
export async function deleteCity({ actorUserId, cityId, requestId }) {
  await mapConstraintErrors(() =>
    sequelize.transaction(async (transaction) => {
      const city = await citiesRepository.findByIdForUpdate(cityId, transaction);
      if (!city) throw AppError.notFound('City not found');
      await citiesRepository.destroy(city, transaction);
      await audit.record(
        {
          actor: audit.userActor(actorUserId),
          action: audit.AuditActions.CITY_DELETED,
          entity: { type: audit.AuditEntities.CITY, id: cityId },
          before: toCity(city),
          requestId,
        },
        { transaction },
      );
    }),
  );
  await invalidatePublicCache();
}
