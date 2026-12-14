import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SequelizeStorage, Umzug } from 'umzug';

const databaseDir = dirname(fileURLToPath(import.meta.url));

/**
 * Umzug migrator (R20). Migration files live in src/database/migrations, are named
 * YYYYMMDDHHMMSS-description.js, and export:
 *   export async function up({ context: queryInterface }) {}
 *   export async function down({ context: queryInterface }) {}
 * Applied migrations are recorded in the SequelizeMeta table.
 * @param {import('sequelize').Sequelize} sequelize
 * @param {{ info: Function, warn: Function, error: Function, debug: Function } | undefined} logger
 */
export function createMigrator(sequelize, logger = console) {
  return new Umzug({
    migrations: {
      // cwd + relative pattern keeps globbing working with Windows paths.
      glob: ['migrations/*.js', { cwd: databaseDir }],
      resolve: ({ name, path, context }) => ({
        name,
        up: async () => (await import(pathToFileURL(path).href)).up({ context }),
        down: async () => (await import(pathToFileURL(path).href)).down({ context }),
      }),
    },
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize }),
    logger,
  });
}
