// The Socket.IO Redis adapter (S10-01, R19, R24): what the worker emits reaches the clients of
// every API instance. It runs on the cache Redis; a lost message is only a missed hint, which
// clients notice by its sequence number.
import { createAdapter } from '@socket.io/redis-adapter';
import { redisCache } from '../config/redis.js';

// Redis pub/sub ignores database numbers, so the channels need a name of their own.
const CHANNEL_PREFIX = 'flickbook:socket.io';

/**
 * The adapter calls publish() and drops the promise: with Redis down that would be an unhandled
 * rejection, which ends the process. This keeps the promise, so a caller can await the result.
 */
function createPublishClient() {
  let last = Promise.resolve();
  return {
    on: redisCache.on.bind(redisCache),
    off: redisCache.off.bind(redisCache),
    publish(...args) {
      last = redisCache.publish(...args);
      last.catch(() => {});
      return last;
    },
    lastPublish: () => last,
  };
}

/** For the worker, which only sends: it has no clients of its own to deliver to. */
export function createSendOnlyAdapter() {
  const publishClient = createPublishClient();
  const ignore = () => {};
  const noSubscriptions = {
    on: ignore,
    off: ignore,
    subscribe: ignore,
    psubscribe: ignore,
    unsubscribe: ignore,
    punsubscribe: ignore,
  };
  return {
    adapter: createAdapter(publishClient, noSubscriptions, { key: CHANNEL_PREFIX }),
    /** Settles with the publish of the emit just made; rejects when Redis did not take it. */
    lastPublish: publishClient.lastPublish,
  };
}

/**
 * For the API: also listens, on a connection of its own (Redis allows nothing else on it). While
 * Redis is down it keeps reconnecting and subscribes again by itself.
 * @param {import('pino').Logger} logger
 */
export function createClusterAdapter(logger) {
  const subscriber = redisCache.duplicate({
    connectionName: 'flickbook-socket-sub',
    lazyConnect: false,
    enableOfflineQueue: true,
    maxRetriesPerRequest: null,
  });
  subscriber.on('error', (error) =>
    logger.warn({ err: error, redis: 'socket-sub' }, 'Redis connection error'),
  );
  // Same as publish: the adapter drops these promises, and closing rejects the waiting ones.
  for (const method of ['subscribe', 'psubscribe', 'unsubscribe', 'punsubscribe']) {
    const original = subscriber[method].bind(subscriber);
    subscriber[method] = (...args) => {
      const result = original(...args);
      result.catch(() => {});
      return result;
    };
  }
  return {
    adapter: createAdapter(createPublishClient(), subscriber, { key: CHANNEL_PREFIX }),
    close: () => subscriber.disconnect(),
  };
}
