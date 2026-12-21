// Public interface of the movies module (S3-01). Other modules (shows in S4, catalogue cache in
// S3-06) call these functions and never import the movies repository or model directly.
//
// - Status is derived: ARCHIVED if archived_at is set, else UPCOMING before release_date (in
//   CATALOGUE_TIMEZONE), else ACTIVE. Only archiving is a stored decision.
// - D17 duplicates are caught by the unique index, which also covers two admins racing.
// - No delete: archive hides a movie from customers and keeps its history (spec 12.1.8).
// - Archive/unarchive are audited in the same transaction; create/edit are not.
// - Public reads go through the catalogue cache (S3-06); every committed write invalidates it.
//   Cache keys include today's catalogue date, so status flips on release day without a write.
import { createHash } from 'node:crypto';
import { DateTime } from 'luxon';
import { UniqueConstraintError } from 'sequelize';
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import * as catalogueCache from '../../shared/cache/catalogueCache.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { bookableStartsAfter } from '../../shared/utils/bookingCutoff.js';
import * as audit from '../audit/audit.service.js';
import { MovieStatus } from './movie.model.js';
import * as moviesRepository from './movies.repository.js';

export { Certifications, Languages, MovieStatus } from './movie.model.js';

/** Today's calendar date ('YYYY-MM-DD') in the catalogue timezone. */
export function catalogueToday(now = DateTime.now()) {
  return now.setZone(env.CATALOGUE_TIMEZONE).toISODate();
}

/**
 * @param {{ archivedAt: Date | null, releaseDate: string }} movie
 * @param {string} today 'YYYY-MM-DD' in the catalogue timezone.
 */
export function movieStatus(movie, today) {
  if (movie.archivedAt) return MovieStatus.ARCHIVED;
  // ISO dates compare correctly as strings.
  return movie.releaseDate > today ? MovieStatus.UPCOMING : MovieStatus.ACTIVE;
}

/** Fields for customers. Archived movies are never returned to them. */
export function toPublicMovie(movie, today = catalogueToday()) {
  return {
    id: movie.id,
    title: movie.title,
    description: movie.description,
    language: movie.language,
    durationMinutes: movie.durationMinutes,
    releaseDate: movie.releaseDate,
    certification: movie.certification,
    posterUrl: movie.posterUrl,
    status: movieStatus(movie, today),
  };
}

/** Fields for admins: public fields plus archive and audit timestamps. */
export function toAdminMovie(movie, today = catalogueToday()) {
  return {
    ...toPublicMovie(movie, today),
    archivedAt: movie.archivedAt?.toISOString() ?? null,
    createdAt: movie.createdAt.toISOString(),
    updatedAt: movie.updatedAt.toISOString(),
  };
}

function duplicateMovieError(cause) {
  return new AppError({
    code: ErrorCodes.MOVIE_ALREADY_EXISTS,
    status: 409,
    message: 'A movie with this title, language and release date already exists',
    cause,
  });
}

/**
 * Runs fn and turns a D17 unique violation into 409 MOVIE_ALREADY_EXISTS. Used outside the
 * transaction, so the failed transaction has already rolled back.
 */
async function rejectDuplicates(fn) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw duplicateMovieError(error);
    throw error;
  }
}

const invalidatePublicCache = () =>
  catalogueCache.invalidate(catalogueCache.CacheNamespaces.MOVIES);

/** @param {object} values Validated create body. */
export async function createMovie(values) {
  const movie = await rejectDuplicates(() => moviesRepository.create(values));
  await invalidatePublicCache();
  return toAdminMovie(movie);
}

/**
 * Admin view: returns archived movies too.
 * @param {string} movieId
 */
export async function getMovieForAdmin(movieId) {
  const movie = await moviesRepository.findById(movieId);
  if (!movie) throw AppError.notFound('Movie not found');
  return toAdminMovie(movie);
}

/**
 * Customer view: an archived movie is reported as not found (spec 12.1.4).
 * @param {string} movieId
 */
export function getPublicMovie(movieId) {
  const today = catalogueToday();
  return catalogueCache.readThrough({
    namespace: catalogueCache.CacheNamespaces.MOVIES,
    key: `detail:${today}:${movieId}`,
    load: async () => {
      const movie = await moviesRepository.findById(movieId);
      // Not found is not cached (load throws), so a movie created later shows up at once.
      if (!movie || movie.archivedAt) throw AppError.notFound('Movie not found');
      return toPublicMovie(movie, today);
    },
  });
}

/**
 * Public catalogue list (S3-05). Archived movies are never listed. Status is filtered against
 * today's date in CATALOGUE_TIMEZONE, the same date toPublicMovie uses, so a movie's listed
 * status always matches the filter. UPCOMING lists soonest release first; ACTIVE and unfiltered
 * lists newest release first.
 *
 * cityId (S4-08, spec 12.1.3): only movies with at least one bookable show (SCHEDULED, before
 * the D2 cutoff) in that city, on any date. A movie belongs to a city only through its shows.
 * The cached answer can lag show changes and passing cutoffs by up to
 * CATALOGUE_CACHE_TTL_SECONDS (shows do not invalidate the movies namespace); the showtimes
 * endpoint is not cached and always tells the truth.
 * @param {{ search?: string, language?: string, status?: 'UPCOMING' | 'ACTIVE',
 *   cityId?: string, page: number, pageSize: number }} query Validated query.
 */
export function listPublicMovies({ search, language, status, cityId, page, pageSize }) {
  const today = catalogueToday();
  // Search text is hashed so any input gives a short, safe key.
  const searchHash = search
    ? createHash('sha256').update(search).digest('base64url').slice(0, 22)
    : '-';
  return catalogueCache.readThrough({
    namespace: catalogueCache.CacheNamespaces.MOVIES,
    key: `list:${today}:${cityId ?? '-'}:${status ?? '-'}:${language ?? '-'}:${searchHash}:${page}:${pageSize}`,
    load: async () => {
      const { rows, count } = await moviesRepository.findPage({
        archived: false,
        search,
        language,
        bookableIn: cityId ? { cityId, startsAfter: bookableStartsAfter() } : undefined,
        releasedBy: status === MovieStatus.ACTIVE ? today : undefined,
        releasedAfter: status === MovieStatus.UPCOMING ? today : undefined,
        releaseOrder: status === MovieStatus.UPCOMING ? 'ASC' : 'DESC',
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      return {
        movies: rows.map((movie) => toPublicMovie(movie, today)),
        pagination: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) },
      };
    },
  });
}

/**
 * Admin list (S3-07): archived movies included, never cached, admin fields. status ARCHIVED
 * lists archived movies only; UPCOMING/ACTIVE list non-archived movies, as on the public list.
 * @param {{ search?: string, language?: string, status?: 'UPCOMING' | 'ACTIVE' | 'ARCHIVED',
 *   page: number, pageSize: number }} query Validated query.
 */
export async function listAdminMovies({ search, language, status, page, pageSize }) {
  const today = catalogueToday();
  const { rows, count } = await moviesRepository.findPage({
    archived: status ? status === MovieStatus.ARCHIVED : undefined,
    search,
    language,
    releasedBy: status === MovieStatus.ACTIVE ? today : undefined,
    releasedAfter: status === MovieStatus.UPCOMING ? today : undefined,
    releaseOrder: status === MovieStatus.UPCOMING ? 'ASC' : 'DESC',
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return {
    movies: rows.map((movie) => toAdminMovie(movie, today)),
    pagination: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) },
  };
}

/**
 * Partial update. An archived movie must be unarchived first, so a hidden movie is not
 * changed by mistake.
 * @param {string} movieId
 * @param {object} changes Validated update body (at least one field).
 */
export async function updateMovie(movieId, changes) {
  const movie = await rejectDuplicates(() =>
    sequelize.transaction(async (transaction) => {
      const current = await moviesRepository.findByIdForUpdate(movieId, transaction);
      if (!current) throw AppError.notFound('Movie not found');
      if (current.archivedAt) {
        throw new AppError({
          code: ErrorCodes.MOVIE_ARCHIVED,
          status: 409,
          message: 'Unarchive the movie before editing it',
        });
      }
      return moviesRepository.update(current, changes, transaction);
    }),
  );
  await invalidatePublicCache();
  return toAdminMovie(movie);
}

/**
 * Sets or clears archived_at and writes the audit row in the same transaction. Repeating the
 * current state changes nothing and writes no audit row.
 */
async function setArchived({ archive, actorUserId, movieId, reason, requestId }) {
  const result = await sequelize.transaction(async (transaction) => {
    const movie = await moviesRepository.findByIdForUpdate(movieId, transaction);
    if (!movie) throw AppError.notFound('Movie not found');

    const isArchived = movie.archivedAt !== null;
    if (isArchived === archive) return { movie: toAdminMovie(movie), changed: false };

    const before = { archivedAt: movie.archivedAt?.toISOString() ?? null };
    const updated = await moviesRepository.update(
      movie,
      { archivedAt: archive ? new Date() : null },
      transaction,
    );
    await audit.record(
      {
        actor: audit.userActor(actorUserId),
        action: archive ? audit.AuditActions.MOVIE_ARCHIVED : audit.AuditActions.MOVIE_UNARCHIVED,
        entity: { type: audit.AuditEntities.MOVIE, id: movieId },
        before,
        after: { archivedAt: updated.archivedAt?.toISOString() ?? null },
        reason,
        requestId,
      },
      { transaction },
    );
    return { movie: toAdminMovie(updated), changed: true };
  });
  // After commit, so no reader can cache the old state under the new generation.
  if (result.changed) await invalidatePublicCache();
  return result;
}

/**
 * Hides the movie from customers (spec 12.1.4); its history stays.
 * @param {{ actorUserId: string, movieId: string, reason: string, requestId?: string }} params
 */
export function archiveMovie(params) {
  return setArchived({ ...params, archive: true });
}

/**
 * Makes an archived movie visible again.
 * @param {{ actorUserId: string, movieId: string, reason: string, requestId?: string }} params
 */
export function unarchiveMovie(params) {
  return setArchived({ ...params, archive: false });
}
