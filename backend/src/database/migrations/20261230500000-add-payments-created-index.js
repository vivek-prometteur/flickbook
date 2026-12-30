// S12-05: the health monitor counts the payments of the last day every minute; without this it
// would read every payment ever made. The admin's payment list (newest first) uses it too.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(
    'CREATE INDEX payments_created_idx ON payments (created_at)',
  );
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP INDEX IF EXISTS payments_created_idx');
}
