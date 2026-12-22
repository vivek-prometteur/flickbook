// Redis-backed rate limiting (spec 12.7.1 brute-force login; S2-07). Counters live in the cache
// Redis instance (R19) so every API process shares them. Each limiter has its own key prefix.
//
// If Redis is down the request is allowed (fail open) and the error is logged: losing the
// cache must not lock every user out of login. Argon2id still makes each password guess slow.
import { createHash } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { logger } from '../config/logger.js';
import { redisCache } from '../config/redis.js';
import { AppError, ErrorCodes } from '../shared/errors/AppError.js';

/**
 * Key for per-account limits: a hash of the normalised email, so no email (PII) is written to
 * Redis key names.
 * @param {string} email
 */
function accountKey(email) {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32);
}

/**
 * @param {object} options
 * @param {string} options.name Unique per limiter; becomes the Redis prefix `rl:<name>:`.
 * @param {number} options.limit Requests allowed per window.
 * @param {number} options.windowSeconds
 * @param {'ip' | 'account' | 'user'} options.keyBy 'account' reads the validated body's email,
 *   so put the limiter after validate(); 'user' reads the access token's user id, so put it
 *   after authenticate.
 * @param {boolean} [options.countFailuresOnly] Count only responses with status >= 400 (a
 *   successful login does not use up the account's allowance).
 * @returns {import('express').RequestHandler}
 */
export function createRateLimiter({
  name,
  limit,
  windowSeconds,
  keyBy,
  countFailuresOnly = false,
}) {
  return rateLimit({
    windowMs: windowSeconds * 1000,
    limit,
    // RateLimit + RateLimit-Policy headers, and Retry-After on 429.
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: countFailuresOnly,
    // Default keyGenerator is the client IP (IPv6 grouped by /56); `trust proxy` is set in app.js.
    ...(keyBy === 'account' && {
      keyGenerator: (req) => {
        const email = req.valid?.body?.email;
        if (typeof email !== 'string' || email.trim() === '') {
          // Wiring bug, not a client error: on today's routes validate() runs first and
          // rejects a body without email (400). Fail loudly (500 + logged stack) instead of
          // putting every request under one shared '' key.
          throw new Error(
            `Rate limiter "${name}" needs req.valid.body.email; put it after validate()`,
          );
        }
        return accountKey(email);
      },
    }),
    ...(keyBy === 'user' && {
      keyGenerator: (req) => {
        const userId = req.auth?.userId;
        // Wiring bug: without authenticate first, every request would share one key.
        if (typeof userId !== 'string' || userId === '') {
          throw new Error(
            `Rate limiter "${name}" needs req.auth.userId; put it after authenticate`,
          );
        }
        return userId;
      },
    }),
    store: new RedisStore({
      prefix: `rl:${name}:`,
      sendCommand: (command, ...args) => redisCache.call(command, ...args),
    }),
    passOnStoreError: true,
    logger,
    handler: (req, res, next) => {
      req.log?.warn({ limiter: name }, 'Rate limit exceeded');
      next(
        new AppError({
          code: ErrorCodes.RATE_LIMITED,
          status: 429,
          message: 'Too many attempts. Please wait and try again.',
        }),
      );
    },
  });
}
