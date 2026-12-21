import { Op } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { Movie } from './movie.model.js';

/** Escapes LIKE wildcards so a search for "100%" matches the text, not everything. */
function escapeLike(text) {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * One page of movies, for the public catalogue (archived: false, spec 12.1.4) and the admin list.
 * @param {object} params
 * @param {boolean} [params.archived] false: not archived only; true: archived only; omitted: both.
 * @param {string} [params.search] Case-insensitive substring of the title.
 * @param {string} [params.language]
 * @param {string} [params.releasedBy] 'YYYY-MM-DD': only release_date <= this (ACTIVE).
 * @param {string} [params.releasedAfter] 'YYYY-MM-DD': only release_date > this (UPCOMING).
 * @param {{ cityId: string, startsAfter: Date }} [params.bookableIn] Only movies with a
 *   SCHEDULED show in this city starting after startsAfter (bookableStartsAfter(now), D2).
 * @param {'ASC' | 'DESC'} params.releaseOrder
 * @param {number} params.limit
 * @param {number} params.offset
 */
export function findPage({
  archived,
  search,
  language,
  releasedBy,
  releasedAfter,
  bookableIn,
  releaseOrder,
  limit,
  offset,
}) {
  const where = {};
  if (bookableIn) {
    // Read-only EXISTS over shows/screens/theatres (S4-08, spec 12.1.3): the city link of a
    // movie exists only through its shows. Values are escaped, not interpolated raw.
    where[Op.and] = [
      sequelize.literal(`EXISTS (
        SELECT 1
        FROM shows s
        JOIN screens sc ON sc.id = s.screen_id
        JOIN theatres t ON t.id = sc.theatre_id
        WHERE s.movie_id = "Movie"."id"
          AND s.status = 'SCHEDULED'
          AND s.start_time > ${sequelize.escape(bookableIn.startsAfter)}
          AND t.city_id = ${sequelize.escape(bookableIn.cityId)}
      )`),
    ];
  }
  if (archived !== undefined) where.archivedAt = archived ? { [Op.ne]: null } : null;
  if (search) where.title = { [Op.iLike]: `%${escapeLike(search)}%` };
  if (language) where.language = language;
  if (releasedBy) where.releaseDate = { [Op.lte]: releasedBy };
  if (releasedAfter) where.releaseDate = { [Op.gt]: releasedAfter };

  return Movie.findAndCountAll({
    where,
    // id last so equal dates and titles still page in a stable order.
    order: [
      ['releaseDate', releaseOrder],
      ['title', 'ASC'],
      ['id', 'ASC'],
    ],
    limit,
    offset,
  });
}

/**
 * @param {object} values Already validated and normalized.
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function create(values, { transaction } = {}) {
  return Movie.create(values, { transaction });
}

/**
 * @param {string} id
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 */
export function findById(id, { transaction } = {}) {
  return Movie.findByPk(id, { transaction });
}

/**
 * Finds a movie and locks the row (SELECT ... FOR UPDATE) until the transaction ends, so an
 * edit and an archive of the same movie run one after the other.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 */
export function findByIdForUpdate(id, transaction) {
  return Movie.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

/**
 * Updates the given columns of a locked movie and returns it with the new values.
 * @param {Movie} movie Instance loaded with findByIdForUpdate in the same transaction.
 * @param {object} changes
 * @param {import('sequelize').Transaction} transaction
 */
export function update(movie, changes, transaction) {
  return movie.update(changes, { transaction });
}
