import { Redis } from 'ioredis';
import { env } from './env.js';

/**
 * Two separate Redis connections (R19):
 * - cache: catalogue cache, rate-limit counters, Socket.IO adapter. Eviction is allowed.
 * - queue: BullMQ only. The server must run with maxmemory-policy noeviction.
 * PostgreSQL stays the source of truth, so losing either must never allow a double booking.
 */

// Replaced by connectRedis() with a logger. Listening from creation stops an early
// connection error from becoming an unhandled 'error' event that crashes the process.
let onClientError = () => {};

function createClient(url, name) {
  const client = new Redis(url, {
    connectionName: `flickbook-${name}`,
    // Fail fast instead of queueing commands while disconnected, so callers can degrade.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 5000,
    lazyConnect: true,
  });
  client.on('error', (error) => onClientError(name, error));
  return client;
}

export const redisCache = createClient(env.REDIS_CACHE_URL, 'cache');
export const redisQueue = createClient(env.REDIS_QUEUE_URL, 'queue');

const clients = [
  ['cache', redisCache],
  ['queue', redisQueue],
];

export async function connectRedis(logger) {
  onClientError = (name, error) =>
    logger.warn({ err: error, redis: name }, 'Redis connection error');

  for (const [name, client] of clients) {
    try {
      await client.connect();
    } catch (error) {
      // Not fatal at boot: readiness reports it and ioredis keeps reconnecting.
      logger.warn({ err: error, redis: name }, 'Redis unavailable at startup');
    }
  }
}

export async function pingRedis(client) {
  const reply = await client.ping();
  if (reply !== 'PONG') throw new Error(`Unexpected Redis PING reply: ${reply}`);
}

export async function closeRedis() {
  await Promise.allSettled(
    clients.map(([, client]) =>
      client.status === 'ready' ? client.quit() : Promise.resolve(client.disconnect()),
    ),
  );
}
