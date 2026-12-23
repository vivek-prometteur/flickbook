// Validates process.env once at boot. An invalid config stops the process before it serves traffic.
import { IANAZone } from 'luxon';
import { z } from 'zod';

const csv = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()).min(1));

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z.url(),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),

  // Separate instances (R19): the cache may evict keys, the queue must not.
  REDIS_CACHE_URL: z.url(),
  REDIS_QUEUE_URL: z.url(),

  CORS_ORIGINS: csv,

  // Access tokens (D13): short-lived JWTs held in browser memory only.
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  // Refresh tokens (D13): 7 days, rotated on every use.
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(604800),
  // CSRF (R18): key for the signed double-submit token, HMAC(CSRF_SECRET, refresh token).
  CSRF_SECRET: z.string().min(32, 'CSRF_SECRET must be at least 32 characters'),
  // Domain for the readable fb_csrf cookie, e.g. "flickbook.in" so app.<domain> can read a
  // cookie set by api.<domain>. Empty = host-only (fine for localhost, where ports share cookies).
  COOKIE_DOMAIN: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined),

  // Auth rate limits (S2-07), all over one window. Account limits are keyed by email.
  AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  AUTH_LOGIN_IP_LIMIT: z.coerce.number().int().positive().default(20),
  // Counts failed logins only, so a user who signs in normally is never blocked.
  AUTH_LOGIN_ACCOUNT_LIMIT: z.coerce.number().int().positive().default(10),
  AUTH_REGISTER_IP_LIMIT: z.coerce.number().int().positive().default(10),
  AUTH_REGISTER_ACCOUNT_LIMIT: z.coerce.number().int().positive().default(5),
  AUTH_REFRESH_IP_LIMIT: z.coerce.number().int().positive().default(60),

  // Catalogue (S3-01): a movie is UPCOMING until its release_date starts in this zone (D16 en-IN).
  CATALOGUE_TIMEZONE: z
    .string()
    .default('Asia/Kolkata')
    .refine((zone) => IANAZone.isValidZone(zone), 'CATALOGUE_TIMEZONE must be an IANA zone'),
  // Catalogue cache (S3-06): longest time a public read can be stale if an invalidation fails.
  CATALOGUE_CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(86400).default(300),

  // Shows (S4). D2: booking closes this many minutes before start; a new show must start at
  // least this far ahead (owner-approved 2026-12-17). D15: cleaning buffer after each show,
  // stored in shows.blocked_until; changing it affects new or rescheduled shows only.
  BOOKING_CUTOFF_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
  SHOW_CLEANING_BUFFER_MINUTES: z.coerce.number().int().min(0).max(240).default(20),

  // Reservations (S5). D1: a seat hold lasts this many minutes, no extension.
  RESERVATION_HOLD_MINUTES: z.coerce.number().int().min(1).max(60).default(8),
  // D3: seats in one reservation. D4: holds a user may have ACTIVE (not past expires_at) at
  // once, per show and overall.
  RESERVATION_MAX_SEATS: z.coerce.number().int().min(1).max(50).default(10),
  RESERVATION_MAX_ACTIVE_PER_SHOW: z.coerce.number().int().min(1).max(10).default(1),
  RESERVATION_MAX_ACTIVE_TOTAL: z.coerce.number().int().min(1).max(20).default(2),
  // Abuse guard on POST /reservations (R17, spec 12.7): attempts per user per window, every
  // attempt counted (successes and refusals).
  RESERVATION_RATE_LIMIT: z.coerce.number().int().positive().default(20),
  RESERVATION_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(600),

  // Row-lock handling (S5-06, CLAUDE.md §4.2): longest wait for one lock in a seat-claiming
  // transaction, then up to DB_LOCK_RETRY_MAX whole-transaction retries (40P01/55P03 only) with
  // random waits of 0..base*2^n ms.
  DB_LOCK_TIMEOUT_MS: z.coerce.number().int().min(50).max(30000).default(2000),
  DB_LOCK_RETRY_MAX: z.coerce.number().int().min(0).max(3).default(3),
  DB_LOCK_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(1).max(1000).default(50),

  // Idempotency keys (S5-05, R3): how long a key and its stored response are kept.
  IDEMPOTENCY_KEY_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),

  // Background jobs (S6-01, R6). A failing job is retried QUEUE_JOB_ATTEMPTS times in all, with
  // exponential waits starting at QUEUE_JOB_BACKOFF_MS; then it stays in the failed set (shown
  // in the admin failed-job view) for QUEUE_FAILED_JOB_RETENTION_DAYS.
  QUEUE_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  QUEUE_JOB_BACKOFF_MS: z.coerce.number().int().min(100).max(600000).default(2000),
  QUEUE_FAILED_JOB_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  // Longest an API request waits to enqueue a job (e.g. the S6-02 expiry job) before giving up;
  // the request still succeeds and the sweeper catches up (S6-06).
  QUEUE_ENQUEUE_TIMEOUT_MS: z.coerce.number().int().min(50).max(10000).default(1000),
  // Jobs one worker process runs at the same time, per queue.
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  // Expiry sweeper (S6-04): runs every RESERVATION_SWEEP_EVERY_MS, expires at most
  // RESERVATION_SWEEP_BATCH_SIZE holds per transaction (≤ 500, sprint plan) and at most
  // RESERVATION_SWEEP_MAX_BATCHES batches per run; the next run continues.
  RESERVATION_SWEEP_EVERY_MS: z.coerce.number().int().min(10000).max(3600000).default(60000),
  RESERVATION_SWEEP_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(500),
  RESERVATION_SWEEP_MAX_BATCHES: z.coerce.number().int().min(1).max(100).default(20),
  // Show lifecycle job (S6-05): how often ended SCHEDULED shows are marked COMPLETED.
  SHOW_LIFECYCLE_EVERY_MS: z.coerce.number().int().min(10000).max(3600000).default(300000),

  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
});

/**
 * Parses an env-like object. Returns the typed config or throws an Error listing every problem.
 * @param {Record<string, string | undefined>} source
 */
export function parseEnv(source) {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return Object.freeze(result.data);
}

function loadEnv() {
  try {
    return parseEnv(process.env);
  } catch (error) {
    // The logger depends on this config, so report directly and fail fast.
    console.error(error.message);
    process.exit(1);
  }
}

export const env = loadEnv();
