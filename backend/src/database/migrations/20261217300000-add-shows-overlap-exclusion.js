// S4-02: no two shows on one screen may overlap (R21, CLAUDE.md §4.6; 12.2.2, 12.2.9).
//
// - A show blocks its screen for [start_time, blocked_until): the film plus the D15 cleaning
//   buffer. Half-open, so a show may start exactly when the previous one's buffer ends.
// - CANCELLED shows free their slot; SCHEDULED and COMPLETED ones keep it.
// - PostgreSQL checks this under concurrency: of two overlapping inserts (or reschedules), the
//   second waits for the first and fails with 23P01 once it commits. The service maps that to
//   409 (S4-03, S4-07); no application-level pre-check is trusted.
// - blocked_until is a stored column because end_time + interval is not IMMUTABLE (42P17).
// - btree_gist (migration 20261214000000) provides GiST equality for screen_id.

const CONSTRAINT = 'shows_screen_no_overlap_excl';

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(`
    ALTER TABLE shows ADD CONSTRAINT ${CONSTRAINT}
      EXCLUDE USING gist (
        screen_id WITH =,
        tstzrange(start_time, blocked_until, '[)') WITH &&
      ) WHERE (status <> 'CANCELLED')
  `);
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query(`ALTER TABLE shows DROP CONSTRAINT IF EXISTS ${CONSTRAINT}`);
}
