import { Sequelize } from 'sequelize';
import { env } from './env.js';

// Schema changes only through Umzug migrations; sequelize.sync() is banned (lint rule enforces it).
export const sequelize = new Sequelize(env.DATABASE_URL, {
  dialect: 'postgres',
  logging: false,
  timezone: '+00:00',
  pool: {
    max: env.DB_POOL_MAX,
    min: 0,
    acquire: env.DB_POOL_ACQUIRE_TIMEOUT_MS,
    idle: 10000,
  },
  dialectOptions: {
    // Stops a runaway query from holding a connection and its locks indefinitely.
    statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,
    // The same for a transaction whose code stopped sending statements.
    idle_in_transaction_session_timeout: env.DB_IDLE_IN_TRANSACTION_TIMEOUT_MS,
    // A server that does not answer must not hold a place in the pool either.
    connectionTimeoutMillis: env.DB_POOL_ACQUIRE_TIMEOUT_MS,
    application_name: 'flickbook',
  },
  define: {
    underscored: true,
    timestamps: true,
  },
});

export async function checkDatabase() {
  await sequelize.query('SELECT 1');
}

/** The pool right now; `waiting` is how many callers have no connection yet (S12-06). */
export function getPoolStats() {
  const { maxSize, size, using, waiting } = sequelize.connectionManager.pool;
  return { max: maxSize, size, using, waiting };
}

export async function closeDatabase() {
  await sequelize.close();
}
