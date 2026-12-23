// S6-05: index for the show lifecycle job (ended SCHEDULED shows → COMPLETED, every 5 min).
//
// - Partial on status = 'SCHEDULED': the job only looks for SCHEDULED shows with
//   end_time <= now(). Shows are never deleted, so without it every run would scan the whole
//   history; with it the index holds only shows still to run (or just ended), and a show leaves
//   it once it is COMPLETED or CANCELLED.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(`
    CREATE INDEX shows_scheduled_end_idx ON shows (end_time) WHERE status = 'SCHEDULED'
  `);
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP INDEX IF EXISTS shows_scheduled_end_idx');
}
