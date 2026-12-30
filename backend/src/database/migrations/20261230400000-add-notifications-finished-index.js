// S12-08: the cleanup job deletes emails that were finished (SENT, FAILED, SKIPPED) long ago. This
// finds the oldest of them without reading the whole table. A finished notification never changes
// again, so updated_at is when it was finished.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(
    `CREATE INDEX notifications_finished_idx ON notifications (updated_at)
     WHERE status <> 'PENDING'`,
  );
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP INDEX IF EXISTS notifications_finished_idx');
}
