// S9-05: the job that settles cancelled shows looks for their remaining holds and bookings every
// few seconds. Cancelled shows are few; this finds them without reading every show. Their
// bookings then come from bookings_show_status_idx.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(
    `CREATE INDEX shows_cancelled_idx ON shows (id) WHERE status = 'CANCELLED'`,
  );
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP INDEX IF EXISTS shows_cancelled_idx');
}
