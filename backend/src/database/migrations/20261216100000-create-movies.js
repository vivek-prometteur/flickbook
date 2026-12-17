// S3-01: movies catalogue (spec §3.2, §12.1; D17; R13).
//
// - Status is derived, not stored: ARCHIVED when archived_at is set, otherwise UPCOMING or ACTIVE
//   by comparing release_date with today's date in the catalogue timezone (computed in the
//   service with Luxon). A stored UPCOMING/ACTIVE would go stale on release day.
// - release_date is a calendar date (date), not a moment in time.
// - language is an ISO 639-1 code from a fixed list, so D17 cannot be bypassed by spelling or
//   case ("Hindi" vs "hindi"). Display names live in the frontend. Adding a language needs a new
//   migration that replaces movies_language_chk (and the matching list in movies.schemas.js).
// - D17 uniqueness: (lower(title), language, release_date). Archived movies still count, so an
//   archived movie cannot be re-created as a duplicate; it is unarchived instead.
// - No hard delete: there is no delete endpoint. In S4, shows.movie_id gets
//   REFERENCES movies (id) ON DELETE RESTRICT, so the database also refuses it.
// - poster_url is a plain https URL for v1 (R13); the frontend shows a fallback on failure.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

    await run(`
      CREATE TABLE movies (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        title            varchar(200) NOT NULL,
        description      varchar(5000),
        language         varchar(2) NOT NULL,
        duration_minutes smallint NOT NULL,
        release_date     date NOT NULL,
        certification    varchar(10) NOT NULL,
        poster_url       varchar(2048),
        archived_at      timestamptz,
        created_at       timestamptz NOT NULL DEFAULT now(),
        updated_at       timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT movies_title_trimmed_chk CHECK (title = btrim(title) AND title <> ''),
        CONSTRAINT movies_language_chk
          CHECK (language IN ('en', 'hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'gu', 'pa', 'or')),
        CONSTRAINT movies_duration_chk CHECK (duration_minutes BETWEEN 1 AND 600),
        CONSTRAINT movies_certification_chk
          CHECK (certification IN ('U', 'UA', 'UA 7+', 'UA 13+', 'UA 16+', 'A', 'S')),
        CONSTRAINT movies_poster_url_https_chk
          CHECK (poster_url IS NULL OR poster_url ~ '^https://')
      )
    `);

    // D17: the real duplicate guard, also against two admins creating the same movie at once.
    await run(`
      CREATE UNIQUE INDEX movies_title_language_release_uq
        ON movies (lower(title), language, release_date)
    `);
    // The listing index is added in S3-05 (20261217100000-add-movies-listing-index.js).
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP TABLE IF EXISTS movies');
}
