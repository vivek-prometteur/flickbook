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
    acquire: 10000,
    idle: 10000,
  },
  dialectOptions: {
    // Stops a runaway query from holding a connection and its locks indefinitely.
    statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,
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

export async function closeDatabase() {
  await sequelize.close();
}
