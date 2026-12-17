// S3-05: index for the public catalogue list (GET /movies).
//
// - Partial on archived_at IS NULL: the public list never shows archived movies.
// - (release_date, title, id) matches the list order (by release date, then title, then id),
//   so a page is read in index order and the status filter (release_date <= / > today) is a
//   range scan. Postgres reads it backwards for the newest-first order.
// - Title search is a case-insensitive substring (ILIKE '%…%'), which a btree index cannot
//   serve. The catalogue is small (hundreds of rows) and S3-06 caches pages, so no trigram
//   index (it would need the pg_trgm extension).

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(`
    CREATE INDEX movies_public_listing_idx
      ON movies (release_date, title, id)
      WHERE archived_at IS NULL
  `);
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP INDEX IF EXISTS movies_public_listing_idx');
}
