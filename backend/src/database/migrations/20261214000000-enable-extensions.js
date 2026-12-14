// btree_gist lets a GiST exclusion constraint compare screen_id with "=" alongside a time range.
// Needed by the show-overlap constraint in Sprint 4 (R21, CLAUDE.md §4.6).

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP EXTENSION IF EXISTS btree_gist');
}
