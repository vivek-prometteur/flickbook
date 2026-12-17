// S4-01: shows (spec §3.4, §7, §9 "Show lifecycle rule", §11.1; R16, R21).
//
// - One movie on one screen at one time. movie_id and screen_id are ON DELETE RESTRICT: a
//   movie or screen that was ever scheduled cannot be deleted (screen delete already maps the
//   FK error to 409 SCREEN_HAS_DEPENDENTS; movies have no delete endpoint, 12.1.8).
// - Times are timestamptz (UTC). The theatre's IANA timezone is on theatres; S4-03 computes
//   end_time and blocked_until with Luxon.
// - blocked_until = end_time + D15 cleaning buffer, stored so S4-02's GiST exclusion can use a
//   plain column (an expression like end_time + interval is not IMMUTABLE: 42P17). The CHECK
//   keeps start < end <= blocked_until.
// - status is SCHEDULED, CANCELLED or COMPLETED only (R16). Bookability (booking open/closed)
//   is derived from status, start_time and the D2 cutoff, never stored (S4-06).
// - version starts at 1 and goes up on every edit, for S4-07's stale-write check (409).
// - The overlap exclusion constraint is S4-02.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

    await run(`
      CREATE TABLE shows (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        movie_id      uuid NOT NULL REFERENCES movies (id) ON DELETE RESTRICT,
        screen_id     uuid NOT NULL REFERENCES screens (id) ON DELETE RESTRICT,
        start_time    timestamptz NOT NULL,
        end_time      timestamptz NOT NULL,
        blocked_until timestamptz NOT NULL,
        status        varchar(20) NOT NULL DEFAULT 'SCHEDULED',
        version       integer NOT NULL DEFAULT 1,
        created_at    timestamptz NOT NULL DEFAULT now(),
        updated_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT shows_status_chk CHECK (status IN ('SCHEDULED', 'CANCELLED', 'COMPLETED')),
        CONSTRAINT shows_times_chk CHECK (start_time < end_time AND end_time <= blocked_until),
        CONSTRAINT shows_version_chk CHECK (version >= 1)
      )
    `);
    // Screen schedule (admin list, S4-11 "future shows of this screen") and the FK check when a
    // screen is deleted. S4-02's GiST index is partial (not CANCELLED), so it cannot do the
    // FK check alone.
    await run(`CREATE INDEX shows_screen_start_idx ON shows (screen_id, start_time)`);
    // Customer listing (S4-08): a movie's scheduled shows by time (spec §7.4).
    await run(`
      CREATE INDEX shows_movie_start_idx ON shows (movie_id, start_time)
      WHERE status = 'SCHEDULED'
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP TABLE IF EXISTS shows');
}
