// S10-02: the per-show sequence number of seat and show events (CLAUDE.md §4.8).
//
// version goes up by one in the transaction of every change that customers watching the show are
// told about. The seat map returns the version it was read at, so a client can tell an event it
// already has, the next one, and a gap (then it refetches).
//
// - Not shows.version: that one is the admins' edit check (S4-07); seat changes must not touch it.
// - Its own table, not a column of shows: new holds take the show row FOR SHARE. Updating that
//   row in the same transaction would make two holds of one show deadlock.
// - The row stays locked until commit, so numbers are given in commit order without gaps.
// - Existing shows get their row here; a new show gets it with its first event.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      CREATE TABLE show_event_versions (
        show_id uuid PRIMARY KEY REFERENCES shows (id) ON DELETE CASCADE,
        version integer NOT NULL,
        CONSTRAINT show_event_versions_version_chk CHECK (version >= 0)
      )
    `);
    await run('INSERT INTO show_event_versions (show_id, version) SELECT id, 0 FROM shows');
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP TABLE IF EXISTS show_event_versions');
}
