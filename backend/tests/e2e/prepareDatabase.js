// Makes the database of the end-to-end tests from scratch (S11-09): drop, create, migrate, sample
// data, one admin. Started by frontend/e2e/stack.js, which sets the environment. Only ever touches
// a database whose name ends in _e2e, and the Redis databases of the same run.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Redis from 'ioredis';
import pg from 'pg';
import { hashPassword } from '../../src/modules/auth/password.js';

const databaseUrl = new URL(process.env.DATABASE_URL);
const database = databaseUrl.pathname.slice(1);
if (!/^\w+_e2e$/.test(database)) throw new Error(`Refusing to reset the database "${database}"`);

async function withClient(url, work) {
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}

const serverUrl = new URL(databaseUrl);
serverUrl.pathname = '/postgres';
await withClient(serverUrl, async (client) => {
  await client.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${database}`);
});

for (const url of [process.env.REDIS_CACHE_URL, process.env.REDIS_QUEUE_URL]) {
  const redis = new Redis(url);
  await redis.flushdb(); // this run's own numbered database, not the whole server
  await redis.quit();
}

const run = (path, ...args) =>
  execFileSync(
    process.execPath,
    [fileURLToPath(new URL(`../../src/database/${path}`, import.meta.url)), ...args],
    { stdio: 'inherit' },
  );
run('migrate.js', 'up');
run('seed.js');

await withClient(databaseUrl, async (client) => {
  const { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } = process.env;
  await client.query(
    `INSERT INTO users (id, email, full_name, password_hash, role)
     VALUES (gen_random_uuid(), $1, 'E2E Admin', $2, 'ADMIN')`,
    [E2E_ADMIN_EMAIL, await hashPassword(E2E_ADMIN_PASSWORD)],
  );
});
