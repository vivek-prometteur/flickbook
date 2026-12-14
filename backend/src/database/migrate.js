// CLI: node src/database/migrate.js <up|down|status>
//   up      apply all pending migrations
//   down    revert the most recent migration (pass --to 0 to revert all)
//   status  list executed and pending migrations
import { parseArgs } from 'node:util';
import { sequelize } from '../config/database.js';
import { createMigrator } from './migrator.js';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { to: { type: 'string' } },
});
const command = positionals[0] ?? 'up';

const migrator = createMigrator(sequelize);

async function run() {
  if (command === 'up') {
    const applied = await migrator.up();
    console.log(`Applied ${applied.length} migration(s).`);
  } else if (command === 'down') {
    const options = values.to === '0' ? { to: 0 } : undefined;
    const reverted = await migrator.down(options);
    console.log(`Reverted ${reverted.length} migration(s).`);
  } else if (command === 'status') {
    const executed = await migrator.executed();
    const pending = await migrator.pending();
    console.log('Executed:', executed.map((m) => m.name).join(', ') || '(none)');
    console.log('Pending: ', pending.map((m) => m.name).join(', ') || '(none)');
  } else {
    throw new Error(`Unknown command "${command}". Use up, down or status.`);
  }
}

try {
  await run();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await sequelize.close();
}
