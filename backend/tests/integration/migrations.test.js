import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabase, sequelize } from '../../src/config/database.js';
import { createMigrator } from '../../src/database/migrator.js';

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
const migrator = createMigrator(sequelize, silentLogger);

async function installedExtensions() {
  const [rows] = await sequelize.query('SELECT extname FROM pg_extension ORDER BY extname');
  return rows.map((row) => row.extname);
}

beforeAll(async () => {
  await migrator.down({ to: 0 });
});

afterAll(async () => {
  // Leave the test database fully migrated for the other integration tests.
  await migrator.up();
  await closeDatabase();
});

describe('migrations (real PostgreSQL)', () => {
  it('every migration applies cleanly from an empty database', async () => {
    const applied = await migrator.up();
    expect(applied.length).toBeGreaterThan(0);
    expect(await migrator.pending()).toEqual([]);
    expect(await installedExtensions()).toContain('btree_gist');
  });

  it('every migration reverts cleanly (each has a working down)', async () => {
    const reverted = await migrator.down({ to: 0 });
    expect(reverted.length).toBeGreaterThan(0);
    expect(await migrator.executed()).toEqual([]);
    expect(await installedExtensions()).not.toContain('btree_gist');
  });

  it('re-applying after a full revert works (up → down → up)', async () => {
    await migrator.up();
    expect(await migrator.pending()).toEqual([]);
  });
});
