// Read-through cache for public catalogue reads (S3-06; spec §10.1, 12.1.5, 12.x "cache is stale",
// "Redis unavailable"). Uses the cache Redis (R19), which may evict keys at any time.
//
// - PostgreSQL stays authoritative: any Redis error or slow reply (> REDIS_TIMEOUT_MS) falls back
//   to the database. A cache failure never fails a request.
// - Invalidation by generation: entries live under `cache:<namespace>:<generation>:<key>`. A write
//   sets a new random generation, so every older entry is ignored at once and expires by TTL.
//   No SCAN/DEL by pattern (slow, and races with readers that are filling the cache).
// - Generations are random UUIDs, never counters: if the generation key is evicted, the next
//   reader picks a new one, so entries from an old generation can never come back.
// - A reader that loaded old rows just before a write stores them under the old generation,
//   which nobody reads any more.
// - If setting the new generation fails (Redis down or slow during a write), the namespace is
//   remembered and invalidated again before this process next uses the cache, and on reconnect.
//   Redis may reload old entries from its snapshot after a restart, so this retry matters. Other
//   API processes do not know about the failed write; for them stale entries last at most
//   CATALOGUE_CACHE_TTL_SECONDS.
// - Only successful loads are cached; errors (e.g. 404) are not.
import { randomUUID } from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { redisCache } from '../../config/redis.js';
import { withTimeout } from '../utils/withTimeout.js';

const REDIS_TIMEOUT_MS = 200;

/** Cache namespaces; each module invalidates only its own. */
export const CacheNamespaces = Object.freeze({
  MOVIES: 'movies',
  CITIES: 'cities',
});

function generationKey(namespace) {
  return `cache:${namespace}:gen`;
}

function redisCall(promise) {
  return withTimeout(promise, REDIS_TIMEOUT_MS, 'Catalogue cache Redis call');
}

/** Namespaces whose invalidation failed in this process and must be retried. */
const pendingInvalidations = new Set();

function setNewGeneration(namespace) {
  return redisCall(redisCache.set(generationKey(namespace), randomUUID()));
}

/** Retries failed invalidations. Throws if Redis still fails, so the caller skips the cache. */
async function retryPendingInvalidations() {
  for (const namespace of [...pendingInvalidations]) {
    await setNewGeneration(namespace);
    pendingInvalidations.delete(namespace);
    logger.info({ namespace }, 'Catalogue cache invalidation retried');
  }
}

redisCache.on('ready', () => {
  retryPendingInvalidations().catch(() => {
    // Still failing: the next readThrough retries (and skips the cache until it succeeds).
  });
});

/** The namespace's current generation, creating one if none exists (first use or evicted). */
async function currentGeneration(namespace) {
  const fresh = randomUUID();
  // SET NX GET (Redis 7): returns the existing generation, or null after storing `fresh`.
  // Two first readers at once still agree on one value.
  const existing = await redisCall(redisCache.set(generationKey(namespace), fresh, 'NX', 'GET'));
  return existing ?? fresh;
}

/**
 * Returns the cached value for key, or runs load() and caches its result.
 * @template T
 * @param {object} params
 * @param {string} params.namespace One of CacheNamespaces.
 * @param {string} params.key Unique within the namespace; include every input the result depends on.
 * @param {() => Promise<T>} params.load Reads from PostgreSQL. Its result must be JSON-safe.
 * @returns {Promise<T>}
 */
export async function readThrough({ namespace, key, load }) {
  let entryKey;
  try {
    // A cached entry may predate a write whose invalidation failed: retry it first.
    if (pendingInvalidations.size > 0) await retryPendingInvalidations();
    const generation = await currentGeneration(namespace);
    entryKey = `cache:${namespace}:${generation}:${key}`;
    const cached = await redisCall(redisCache.get(entryKey));
    if (cached !== null) return JSON.parse(cached);
  } catch (error) {
    logger.warn({ err: error, namespace }, 'Catalogue cache read failed; reading PostgreSQL');
    entryKey = undefined;
  }

  const value = await load();

  if (entryKey) {
    // Not awaited: the response does not wait for the cache write.
    redisCall(
      redisCache.set(entryKey, JSON.stringify(value), 'EX', env.CATALOGUE_CACHE_TTL_SECONDS),
    ).catch((error) => logger.warn({ err: error, namespace }, 'Catalogue cache write failed'));
  }
  return value;
}

/**
 * Makes every cached entry of the namespace unreachable. Call after the write has committed.
 * Never throws: a failure is logged and retried later (see pendingInvalidations).
 * @param {string} namespace One of CacheNamespaces.
 */
export async function invalidate(namespace) {
  try {
    await setNewGeneration(namespace);
    pendingInvalidations.delete(namespace);
  } catch (error) {
    pendingInvalidations.add(namespace);
    logger.error({ err: error, namespace }, 'Catalogue cache invalidation failed; will retry');
  }
}
